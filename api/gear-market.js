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

// Median price of the newest sales, and the average stats of every sale returned.
export function summarizeSales(transactions, recentSales = RECENT_SALES) {
  const cutoff = Date.now() - 30 * 24 * HOUR;
  const sales = transactions
    .map(sale => ({ at: Date.parse(sale?.createdAt), price: Number(sale?.money) / (Number(sale?.quantity) || 1), skills: sale?.item?.skills ?? {} }))
    .filter(sale => sale.at >= cutoff && sale.price > 0)
    .sort((a, b) => b.at - a.at);
  const prices = sales.slice(0, recentSales).map(sale => sale.price).sort((a, b) => a - b);
  const middle = prices.length >> 1;
  const stats = {};
  for (const key of STAT_KEYS) {
    const values = sales.map(sale => sale.skills[key]).filter(Number.isFinite);
    if (values.length) stats[key] = average(values);
  }
  return {
    price: prices.length ? (prices.length % 2 ? prices[middle] : (prices[middle - 1] + prices[middle]) / 2) : null,
    stats
  };
}

// Median sale price per product code. Products without one are left out; the
// planner then keeps the official market price it already has.
async function getProductPrices(recentSales) {
  try {
    const codes = Object.keys(await api.itemTrading.getPrices({}));
    const sales = await Promise.allSettled(codes.map(code => recentSales("trading", code)));
    return Object.fromEntries(codes.map((code, i) => [code, sales[i].value?.price]).filter(([, price]) => price > 0));
  } catch (error) {
    console.warn("Recent product sales unavailable:", error?.message ?? error);
    return {};
  }
}

const STORE_PATH = "gear/market-v1.json";

async function buildGearMarket() {
  // The official game configuration lists every equipment code with its stat ranges.
  const gameConfig = await getGameConfig(api);
  const catalog = Object.values(gameConfig?.items ?? {})
    .map(item => ({ ...item, slot: item.type === "weapon" ? "weapon" : item.usage }))
    .filter(item => item.dynamicStats && SLOTS.includes(item.slot));

  // Started together, so the client sends them as batches; a batch counts as one request.
  const recentSales = async (transactionType, itemCode, count) =>
    summarizeSales((await api.transaction.getPaginatedTransactions({ transactionType, itemCode, limit: 100 })).items, count);
  const productSales = getProductPrices(recentSales);
  const sales = await Promise.allSettled(catalog.map(item =>
    recentSales("itemMarket", item.code, item.rarity === "mythic" ? RECENT_SALES_MYTHIC : RECENT_SALES)));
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
  if (refuse(req, res, { params: ["refresh"] })) return;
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
