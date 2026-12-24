import { createAPIClient } from "@wareraprojects/api";
import { get, put } from "@vercel/blob";
import { cached, getGameConfig, isCronRequest, mapLimit, MINUTE, HOUR, refuse } from "./_shared.js";

const api = createAPIClient({ apiKey: process.env.WARERA_API_KEY, timeoutMs: 15000 });

const MARKET_URL = "https://warera.realmarijn.nl/market?tab=equipment&days=30";
// Weapons have no tier digit in their code; their tier comes from the game config (knife common … tank legendary).
const WEAPON_RARITY = { knife: "Common", gun: "Uncommon", rifle: "Rare", sniper: "Epic", tank: "Legendary", jet: "Mythic" };
const RARITY_BY_CODE = {
  "1": "Common", "2": "Uncommon", "3": "Rare",
  "4": "Epic", "5": "Legendary", "6": "Mythic"
};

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

function parseEquipment(html) {
  const rows = [];
  const table = html.match(/<table[^>]*>[\s\S]*?<tbody[^>]*>([\s\S]*?)<\/tbody>[\s\S]*?<\/table>/i);
  const source = table?.[1] ?? html;
  for (const match of source.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...match[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(cell => cleanText(cell[1]));
    if (cells.length < 6) continue;
    const label = cells[0];
    const codeMatch = label.match(/\b(boots[1-6]|chest[1-6]|gloves[1-6]|helmet[1-6]|pants[1-6]|knife|gun|rifle|sniper|tank|jet)\b/i);
    if (!codeMatch) continue;
    const code = codeMatch[1].toLowerCase();
    const price7d = parseNumber(cells[4]);
    const trades7d = parseNumber(cells[2]);
    // Keep catalog rows even when there were no 7-day trades; missing medians stay null.
    const base = code.replace(/[1-6]$/, "");
    const tierNumber = code.match(/[1-6]$/)?.[0] ?? null;
    rows.push({
      code, name: label, slot: ["boots", "chest", "gloves", "helmet", "pants"].includes(base) ? base : "weapon",
      rarity: tierNumber ? RARITY_BY_CODE[tierNumber] : (WEAPON_RARITY[code] ?? "Weapon"),
      trades7d: trades7d ?? 0, median7d: price7d, median30d: parseNumber(cells[3]),
      lastSale: parseNumber(cells[5])
    });
  }
  return rows;
}

// The full equipment table needs one WarEra transaction request per item, so it
// is built in the background (Vercel Cron / scheduled GitHub workflow calling
// ?refresh=1) and stored in Blob. Visitors read the stored copy. If it is
// missing or older than STORED_MAX_AGE, the table is built live; if that fails,
// the older stored copy is served (the page shows when it was updated).
const STORE_PATH = "gear/market-v1.json";
const STORED_MAX_AGE = 3 * HOUR;

async function buildGearMarket() {
  const response = await fetch(MARKET_URL, {
    headers: { Accept: "text/html", "User-Agent": "FORGE-GearPlanner/1.0" },
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) throw new Error("Equipment market source returned " + response.status);
  const html = await response.text();
  const catalog = parseEquipment(html);
  // Official game configuration contains the stat ranges for every equipment code.
  // Transaction item.skills, when present, is preferred because it represents a real traded item.
  const gameConfig = await getGameConfig(api);
  function valuesFrom(value) {
    if (Array.isArray(value)) return value.map(Number).filter(Number.isFinite);
    if (value && typeof value === "object") {
      for (const key of ["average", "avg", "value", "total"]) {
        if (value[key] != null && Number.isFinite(Number(value[key]))) return [Number(value[key])];
      }
    }
    return value != null && Number.isFinite(Number(value)) ? [Number(value)] : [];
  }
  function average(values) {
    const nums = valuesFrom(values);
    return nums.length ? nums.reduce((sum, n) => sum + n, 0) / nums.length : null;
  }
  function findConfigItem(items, code) {
    if (!items || typeof items !== "object") return null;
    if (!Array.isArray(items) && items[code]) return items[code];
    const values = Array.isArray(items) ? items : Object.values(items);
    return values.find(entry => entry && (entry.code === code || entry.itemCode === code)) || null;
  }
  function officialConfigStats(item) {
    const configItem = findConfigItem(gameConfig?.items ?? gameConfig?.data?.items, item.code);
    const dynamic = configItem?.dynamicStats ?? configItem?.stats ?? {};
    const stats = {};
    for (const key of ["attack", "criticalChance", "criticalDamages", "armor", "precision", "dodge"]) {
      const value = average(dynamic[key]);
      if (value != null) stats[key] = value;
    }
    return stats;
  }
  async function averageTradedStats(item) {
    const response = await api.transaction.getPaginatedTransactions({
      transactionType: "itemMarket", itemCode: item.code, limit: 100
    });
    function transactionRows(payload, depth = 0) {
      if (depth > 4 || payload == null) return [];
      if (Array.isArray(payload)) {
        if (payload.length === 2 && Array.isArray(payload[0])) return payload[0];
        return payload;
      }
      if (typeof payload !== "object") return [];
      for (const key of ["items", "transactions", "results", "data"]) {
        if (payload[key] != null) {
          const found = transactionRows(payload[key], depth + 1);
          if (found.length) return found;
        }
      }
      return [];
    }
    const rows = transactionRows(response);
    const totals = {}, counts = {};
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    for (const transaction of rows) {
      const created = Date.parse(transaction?.createdAt ?? transaction?.updatedAt ?? transaction?.offerCreatedAt ?? "");
      if (Number.isFinite(created) && created < cutoff) continue;
      const equipment = transaction?.item ?? transaction?.equipment ?? {};
      const skills = equipment?.skills ?? equipment?.stats ?? transaction?.skills ?? transaction?.stats ?? {};
      for (const key of ["attack", "criticalChance", "criticalDamages", "armor", "precision", "dodge"]) {
        const raw = skills?.[key];
        if (raw == null || raw === "") continue;
        const value = Number(raw);
        if (Number.isFinite(value)) {
          totals[key] = (totals[key] ?? 0) + value;
          counts[key] = (counts[key] ?? 0) + 1;
        }
      }
    }
    return Object.fromEntries(Object.keys(totals).map(key => [key, totals[key] / counts[key]]));
  }
  const items = await mapLimit(catalog, 6, async item => {
    let stats = {};
    try {
      stats = await averageTradedStats(item);
    } catch (error) {
      console.warn("Recent equipment transaction stats unavailable for " + item.code + ":", error?.message ?? error);
    }
    const transactionStatKeys = Object.keys(stats);
    const configuredStats = officialConfigStats(item);
    let configuredStatCount = 0;
    for (const [key, value] of Object.entries(configuredStats)) {
      if (!Number.isFinite(stats[key])) { stats[key] = value; configuredStatCount += 1; }
    }
    return {
      ...item, stats: Object.keys(stats).length ? stats : null,
      statsBasis: transactionStatKeys.length && configuredStatCount
        ? "WarEra item-market transaction stats, supplemented by official gameConfig dynamic-stat averages"
        : transactionStatKeys.length
          ? "average of real WarEra item-market transaction equipment stats (30-day window)"
          : "average of official WarEra gameConfig dynamic-stat values",
      url: "https://warera.realmarijn.nl/market/" + item.code
    };
  });
  const rows = items.filter(Boolean);
  if (!rows.length) throw new Error("Could not parse live equipment trades from the source.");
  return {
    source: "WarEra RealMarijn equipment market",
    sourceUrl: "https://warera.realmarijn.nl/market?tab=equipment&days=30",
    priceBasis: "7-day median of completed equipment trades",
    updatedAt: new Date().toISOString(),
    items: rows,
    count: rows.length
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
      return res.status(200).json({ ok: true, count: payload.count, updatedAt: payload.updatedAt });
    }

    const stored = await readStored();
    const storedAge = stored ? Date.now() - Date.parse(stored.updatedAt) : Infinity;
    // Fallback: build live, shared by all visitors of this instance for 10 minutes.
    let payload = stored;
    if (!(storedAge <= STORED_MAX_AGE)) {
      try {
        payload = await cached("gear-market-live", 10 * MINUTE, buildGearMarket);
      } catch (error) {
        if (!stored) throw error;
        console.warn("Live equipment market failed, serving the stored copy:", error?.message ?? error);
      }
    }
    res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=600");
    return res.status(200).json(payload);
  } catch (error) {
    console.error("FORGE live equipment market lookup failed:", error?.message ?? error);
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({
      error: "Live equipment prices are temporarily unavailable. No sample prices are provided."
    });
  }
}
