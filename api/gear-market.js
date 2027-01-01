import { createAPIClient } from "@wareraprojects/api";
import { get, put } from "@vercel/blob";
import { cached, getGameConfig, isCronRequest, MINUTE, HOUR, refuse } from "./_shared.js";

const api = createAPIClient({ apiKey: process.env.WARERA_API_KEY, timeoutMs: 15000 });

const MARKET_URL = "https://warera.realmarijn.nl/market?tab=equipment&days=30";
const SLOTS = ["boots", "chest", "gloves", "helmet", "pants", "weapon"];
const STAT_KEYS = ["attack", "criticalChance", "criticalDamages", "armor", "precision", "dodge"];
// Sales per price. Mythic gear sells rarely, so 30 sales would reach back days.
const RECENT_SALES = 30;
const RECENT_SALES_MYTHIC = 10;
const MIN_EXACT_SALES = 3;
const MAX_PAGES = 4;

function cleanText(value) {
  return value.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&").replace(/&#x([\da-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, " ").trim();
}

function parseNumber(value) {
  const normalized = value.replace(/,/g, "").trim();
  if (!normalized || normalized === "—" || normalized === "-") return null;
  const number = Number(normalized);
  return Number.isFinite(number) ? number : null;
}

// 7-day median per item code. The page holds several tables; only rows that
// name an equipment code and have the trade columns are read.
function parseMedians(html) {
  const medians = {};
  for (const match of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...match[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(cell => cleanText(cell[1]));
    if (cells.length < 6) continue;
    const code = cells[0].match(/\b(boots[1-6]|chest[1-6]|gloves[1-6]|helmet[1-6]|pants[1-6]|knife|gun|rifle|sniper|tank|jet)$/)?.[1];
    const price = parseNumber(cells[4]);
    if (code && price > 0) medians[code] = price;
  }
  return medians;
}

async function fetchMedians() {
  const response = await fetch(MARKET_URL, {
    headers: { Accept: "text/html", "User-Agent": "FORGE-GearPlanner/1.0" },
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) throw new Error("Equipment market source returned " + response.status);
  return parseMedians(await response.text());
}

const average = values => values.reduce((sum, n) => sum + n, 0) / values.length;
const capitalize = text => text.charAt(0).toUpperCase() + text.slice(1);

const median = values => {
  const sorted = [...values].sort((a, b) => a - b), middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const MONTH = 30 * 24 * HOUR;

// The priced sales of the last 30 days, newest first.
export function readSales(transactions) {
  const cutoff = Date.now() - MONTH;
  return transactions
    .map(sale => ({ at: Date.parse(sale?.createdAt), price: Number(sale?.money) / (Number(sale?.quantity) || 1), skills: sale?.item?.skills ?? {} }))
    .filter(sale => sale.at >= cutoff && sale.price > 0)
    .sort((a, b) => b.at - a.at);
}

// Median price of the newest sales, and the average stats of all of them.
export function summarizeSales(sales, recentSales = RECENT_SALES) {
  const prices = sales.slice(0, recentSales).map(sale => sale.price);
  const stats = {};
  for (const key of STAT_KEYS) {
    const values = sales.map(sale => sale.skills[key]).filter(Number.isFinite);
    if (values.length) stats[key] = average(values);
  }
  return {
    price: prices.length ? median(prices) : null,
    stats
  };
}

// Least-squares curve of log(price) over the stats (each scaled to 0..1). One
// refit without sales more than 25% off the first curve keeps odd sales out.
function fitPrices(points) {
  const terms = x => x.length === 1 ? [1, x[0], x[0] ** 2] : [1, x[0], x[1], x[0] ** 2, x[0] * x[1], x[1] ** 2];
  const solve = list => {
    const n = terms(list[0].x).length;
    // Normal equations with a tiny ridge, so stats that never vary can't break the solve.
    const m = Array.from({ length: n }, (_, i) => Array.from({ length: n + 1 }, (_, j) => i === j ? 1e-6 : 0));
    for (const { x, price } of list) {
      const t = terms(x);
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) m[i][j] += t[i] * t[j];
        m[i][n] += t[i] * Math.log(price);
      }
    }
    for (let i = 0; i < n; i++) {
      let pivot = i;
      for (let r = i + 1; r < n; r++) if (Math.abs(m[r][i]) > Math.abs(m[pivot][i])) pivot = r;
      [m[i], m[pivot]] = [m[pivot], m[i]];
      for (let r = 0; r < n; r++) {
        if (r === i) continue;
        const factor = m[r][i] / m[i][i];
        for (let j = i; j <= n; j++) m[r][j] -= factor * m[i][j];
      }
    }
    return x => Math.exp(terms(x).reduce((sum, term, i) => sum + term * m[i][n] / m[i][i], 0));
  };
  if (points.length < 12) return null;
  const first = solve(points);
  const kept = points.filter(point => Math.abs(Math.log(point.price / first(point.x))) < 0.25);
  return kept.length < 12 ? first : solve(kept);
}

// A price for every stat roll of an item: [[stat, (second stat,) price, sales], ...].
// Rolls with at least 3 sales use their own median. The rest are estimated from
// the item's other sales, held between the real prices of weaker and stronger rolls;
// their sales count is 0. `sales` is newest first.
export function priceByStats(ranges, sales, recentSales) {
  const keys = Object.keys(ranges);
  const scale = roll => roll.map((value, i) => (value - ranges[keys[i]][0]) / ((ranges[keys[i]][1] - ranges[keys[i]][0]) || 1));
  const groups = new Map(), points = [];
  for (const sale of sales) {
    const roll = keys.map(key => sale.skills[key]);
    if (!roll.every(Number.isFinite)) continue;
    points.push({ x: scale(roll), price: sale.price });
    const group = groups.get(roll.join()) ?? groups.set(roll.join(), { roll, prices: [] }).get(roll.join());
    if (group.prices.length < recentSales) group.prices.push(sale.price);
  }
  const exact = [...groups.values()].filter(group => group.prices.length >= MIN_EXACT_SALES)
    .map(group => ({ ...group, price: median(group.prices) }));
  const estimate = fitPrices(points);

  let rolls = [[]];
  for (const key of keys) {
    const [low, high] = ranges[key];
    rolls = rolls.flatMap(roll => Array.from({ length: high - low + 1 }, (_, i) => [...roll, low + i]));
  }
  return rolls.flatMap(roll => {
    const own = exact.find(group => group.roll.join() === roll.join());
    if (own) return [[...roll, own.price, own.prices.length]];
    if (!estimate) return [];
    const weaker = exact.filter(group => group.roll.every((value, i) => value <= roll[i])).map(group => group.price);
    const stronger = exact.filter(group => group.roll.every((value, i) => value >= roll[i])).map(group => group.price);
    const price = Math.max(Math.min(estimate(scale(roll)), ...stronger), ...weaker);
    return [[...roll, Number(price.toPrecision(5)), 0]];
  });
}

// Sales of one item, a page of 100 at a time until `wanted` sales, 30 days or MAX_PAGES.
async function getSales(transactionType, itemCode, wanted) {
  const found = [];
  let cursor;
  for (let page = 0; page < MAX_PAGES && found.length < wanted; page++) {
    let result;
    try {
      result = await api.transaction.getPaginatedTransactions({ transactionType, itemCode, limit: 100, ...(cursor ? { cursor } : {}) });
    } catch (error) {
      if (!page) throw error;
      break; // the pages already read still give good prices
    }
    found.push(...result.items);
    cursor = result.nextCursor;
    if (!cursor || Date.parse(result.items.at(-1)?.createdAt) < Date.now() - MONTH) break;
  }
  return readSales(found);
}

// Median sale price per product code. Products without one are left out; the
// planner then keeps the official market price it already has.
async function getProductPrices() {
  try {
    const codes = Object.keys(await api.itemTrading.getPrices({}));
    const sales = await Promise.allSettled(codes.map(async code => summarizeSales(await getSales("trading", code, RECENT_SALES))));
    return Object.fromEntries(codes.map((code, i) => [code, sales[i].value?.price]).filter(([, price]) => price > 0));
  } catch (error) {
    console.warn("Recent product sales unavailable:", error?.message ?? error);
    return {};
  }
}

// What crafts really gave, counted from WarEra's own craft log, to check the odds that craft.js assumes.
// shortcut: read by hand for now; the page does not use it until the counts have been looked at.
async function countCrafts() {
  const gameConfig = await getGameConfig(api);
  const gear = Object.values(gameConfig?.items ?? {}).filter(item => item.type === "weapon" || item.type === "equipment");
  const page = (itemCode, cursor) => api.transaction.getPaginatedTransactions({ transactionType: "craftItem", limit: 100, ...(itemCode ? { itemCode } : {}), ...(cursor ? { cursor } : {}) });
  const [byItem, log] = await Promise.all([
    Promise.allSettled(gear.map(item => page(item.code))),
    (async () => {
      const found = [];
      for (let i = 0, cursor; i < 10; i++) {
        const result = await page(null, cursor);
        found.push(...result.items);
        cursor = result.nextCursor;
        if (!cursor) break;
      }
      return found;
    })()
  ]);
  const count = values => values.reduce((counts, value) => ({ ...counts, [value]: (counts[value] ?? 0) + 1 }), {});
  return {
    // No player ids: only what the log holds for each craft.
    fields: [...new Set(log.flatMap(Object.keys))], itemFields: [...new Set(log.flatMap(entry => Object.keys(entry.item ?? {})))],
    log: { crafts: log.length, from: log.at(-1)?.createdAt, to: log[0]?.createdAt, items: count(log.map(entry => entry.item?.code ?? entry.itemCode)), quantity: count(log.map(entry => entry.quantity)), money: count(log.map(entry => entry.money)) },
    stats: Object.fromEntries(gear.map((item, i) => {
      const crafts = byItem[i].value?.items ?? [];
      return [item.code, { crafts: crafts.length, ...Object.fromEntries(Object.keys(item.dynamicStats).map(key => [key, count(crafts.map(entry => entry.item?.skills?.[key]))])) }];
    }))
  };
}

const STORE_PATH = "gear/market-v1.json";

async function buildGearMarket() {
  // The official game configuration lists every equipment code with its stat ranges.
  const gameConfig = await getGameConfig(api);
  const catalog = Object.values(gameConfig?.items ?? {})
    .map(item => ({ ...item, slot: item.type === "weapon" ? "weapon" : item.usage }))
    .filter(item => item.dynamicStats && SLOTS.includes(item.slot));

  // Started together, so the client sends them as batches; a batch counts as one request.
  const productSales = getProductPrices();
  const sales = await Promise.allSettled(catalog.map(async item => {
    const recentSales = item.rarity === "mythic" ? RECENT_SALES_MYTHIC : RECENT_SALES;
    const rollCount = Object.values(item.dynamicStats).reduce((count, [low, high]) => count * (high - low + 1), 1);
    const found = await getSales("itemMarket", item.code, rollCount * 8);
    return { ...summarizeSales(found, recentSales), rolls: priceByStats(item.dynamicStats, found, recentSales) };
  }));
  const failed = sales.find(result => result.status === "rejected");
  if (failed) console.warn("Recent equipment sales unavailable:", failed.reason?.message ?? failed.reason);

  // Items without an official sale price fall back to the RealMarijn 7-day median.
  let medians = {};
  if (sales.some(result => !result.value?.price)) {
    try { medians = await fetchMedians(); } catch (error) { console.warn("7-day medians unavailable:", error?.message ?? error); }
  }

  const items = catalog.map((item, index) => {
    const sale = sales[index].value;
    const stats = {};
    for (const key of STAT_KEYS) {
      if (item.dynamicStats[key]) stats[key] = sale?.stats[key] ?? average([].concat(item.dynamicStats[key]).map(Number));
    }
    return {
      code: item.code, name: item.slot === "weapon" ? capitalize(item.code) : capitalize(item.rarity) + " " + item.slot,
      slot: item.slot, rarity: capitalize(item.rarity), stats,
      // every stat roll with its own price: [...stats, price, sales]; sales 0 = estimated
      rolls: sale?.rolls ?? [],
      price: sale?.price ?? medians[item.code] ?? null,
      priceBasis: sale?.price ? "recent-sales" : medians[item.code] ? "7-day-median" : null,
      url: "https://warera.realmarijn.nl/market/" + item.code
    };
  });
  if (!items.some(item => item.price)) throw new Error("No equipment prices from WarEra sales or the 7-day medians.");
  return {
    updatedAt: new Date().toISOString(),
    items,
    products: await productSales,
    count: items.length,
    recentSalesCount: items.filter(item => item.priceBasis === "recent-sales").length
  };
}

async function readStored() {
  try {
    const blob = await get(STORE_PATH, { access: "private", useCache: false });
    if (!blob || blob.statusCode !== 200) return null;
    const payload = await new Response(blob.stream).json();
    return Array.isArray(payload?.items) && payload.items.length ? payload : null;
  } catch (error) {
    console.warn("Stored equipment market unavailable:", error?.message ?? error);
    return null;
  }
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.setHeader("Cache-Control", "no-store");
    return res.status(405).json({ error: "Method not allowed." });
  }
  if (refuse(req, res, { params: ["refresh", "view"] })) return;
  try {
    if (req.query?.refresh === "1") {
      res.setHeader("Cache-Control", "no-store");
      if (!isCronRequest(req)) return res.status(401).json({ error: "Unauthorized." });
      const payload = await buildGearMarket();
      await put(STORE_PATH, JSON.stringify(payload), {
        access: "private", addRandomSuffix: false, allowOverwrite: true, contentType: "application/json", cacheControlMaxAge: 60
      });
      return res.status(200).json({ ok: true, count: payload.count, recentSalesCount: payload.recentSalesCount, updatedAt: payload.updatedAt });
    }

    if (req.query?.view === "crafts") {
      const payload = await cached("craft-counts", HOUR, countCrafts);
      res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=3600");
      return res.status(200).json(payload);
    }

    // Built live, at most once per CDN window. The stored copy (Vercel Cron / the
    // scheduled GitHub workflow) is only for when the live build fails.
    let payload;
    try {
      payload = await cached("gear-market-live", MINUTE, buildGearMarket);
    } catch (error) {
      payload = await readStored();
      if (!payload) throw error;
      console.warn("Live equipment market failed, serving the stored copy:", error?.message ?? error);
    }
    res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=300");
    return res.status(200).json(payload);
  } catch (error) {
    console.error("FORGE live equipment market lookup failed:", error?.message ?? error);
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({
      error: "Live equipment prices are temporarily unavailable. No sample prices are provided."
    });
  }
}
