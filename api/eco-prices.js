import { createAPIClient } from "@wareraprojects/api";
import { refuse } from "./_shared.js";

const api = createAPIClient({
  apiKey: process.env.WARERA_API_KEY,
  timeoutMs: 15000
});

const labels = {
  ammo: "Ammo",
  bread: "Bread",
  case1: "Basic case",
  case2: "Advanced case",
  coca: "Coca",
  cocain: "Cocaine",
  concrete: "Concrete",
  cookedFish: "Cooked fish",
  fish: "Fish",
  grain: "Grain",
  heavyAmmo: "Heavy ammo",
  iron: "Iron",
  lead: "Lead",
  lightAmmo: "Light ammo",
  limestone: "Limestone",
  livestock: "Livestock",
  oil: "Oil",
  paper: "Paper",
  petroleum: "Petroleum",
  scraps: "Scraps",
  steak: "Steak",
  steel: "Steel",
  wood: "Wood",
  woodenCase: "Wooden case"
};

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.setHeader("Cache-Control", "no-store");
    return res.status(405).json({ error: "Method not allowed." });
  }
  if (refuse(req, res, { params: [] })) return;

  try {
    const prices = await api.itemTrading.getPrices({});
    const items = Object.entries(prices ?? {})
      .map(([code, raw]) => ({ code, name: labels[code], price: Number(typeof raw === "number" ? raw : raw?.price) }))
      .filter(item => Object.hasOwn(labels, item.code) && Number.isFinite(item.price) && item.price > 0)
      .sort((a, b) => a.name.localeCompare(b.name));

    res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");
    return res.status(200).json({ items, fetchedAt: new Date().toISOString() });
  } catch (error) {
    console.error("FORGE economy price lookup failed:", error?.message ?? error);
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({ error: "WarEra market prices are temporarily unavailable." });
  }
}
