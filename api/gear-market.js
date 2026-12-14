import { createAPIClient } from "@wareraprojects/api";

const api = createAPIClient({ apiKey: process.env.WARERA_API_KEY, timeoutMs: 15000 });

const MARKET_URL = "https://warera.realmarijn.nl/market?tab=equipment&days=30";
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
      rarity: tierNumber ? RARITY_BY_CODE[tierNumber] : "Weapon",
      trades7d: trades7d ?? 0, median7d: price7d, median30d: parseNumber(cells[3]),
      lastSale: parseNumber(cells[5])
    });
  }
  return rows;
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed." });
  }
  try {
    const response = await fetch(MARKET_URL, {
      headers: { Accept: "text/html", "User-Agent": "FORGE-GearPlanner/1.0" },
      signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) throw new Error("Equipment market source returned " + response.status);
    const html = await response.text();
    const catalog = parseEquipment(html);
    const items = await Promise.all(catalog.map(async item => {
      let stats = {};
      try {
        const average = await api.gameStat.getEquipmentAvgByCode({ itemCode: item.code });
        const payload = average?.averageStats ?? average?.stats ?? average?.skills ?? average?.data ?? average;
        const base = item.code.replace(/[1-6]$/, "");
        const primaryKey = ({ boots: "dodge", gloves: "precision", helmet: "criticalDamages", chest: "armor", pants: "armor" })[base];
        if (payload && typeof payload === "object" && !Array.isArray(payload)) {
          const source = payload.skills ?? payload.stats ?? payload.averages ?? payload;
          for (const [key, value] of Object.entries(source)) {
            const amount = typeof value === "number" ? value : Number(value?.average ?? value?.avg ?? value?.total ?? value?.value);
            if (Number.isFinite(amount)) stats[key] = amount;
          }
          if (primaryKey && !Number.isFinite(stats[primaryKey])) {
            const scalar = Number(payload.average ?? payload.avg ?? payload.value);
            if (Number.isFinite(scalar)) stats[primaryKey] = scalar;
          }
        } else if (typeof payload === "number" && Number.isFinite(payload) && primaryKey) {
          stats[primaryKey] = payload;
        }
      } catch (error) {
        console.warn("Equipment average stats unavailable for " + item.code + ":", error?.message ?? error);
      }
      // Keep only official averages returned by WarEra; never synthesize missing bonuses.
      return { ...item, stats: Object.keys(stats).length ? stats : null, url: "https://warera.realmarijn.nl/market/" + item.code };
    }));
    if (!items.length) throw new Error("Could not parse live equipment trades from the source.");
    res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=600");
    return res.status(200).json({
      source: "WarEra RealMarijn equipment market",
      sourceUrl: "https://warera.realmarijn.nl/market?tab=equipment&days=30",
      priceBasis: "7-day median of completed equipment trades",
      updatedAt: new Date().toISOString(),
      items,
      count: items.length
    });
  } catch (error) {
    console.error("FORGE live equipment market lookup failed:", error?.message ?? error);
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({
      error: "Live equipment prices are temporarily unavailable. No sample prices are provided."
    });
  }
}
