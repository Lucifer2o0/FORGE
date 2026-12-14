import { createAPIClient } from "@wareraprojects/api";
import { getGameConfig } from "./_shared.js";

const api = createAPIClient({
  apiKey: process.env.WARERA_API_KEY,
  timeoutMs: 15000
});

const MEDIA_BASE = "https://media.warera.io/images/itemsv2";

const weaponAssets = [
  { code: "gun", label: "Gun", file: "gun.webp?v=2" },
  { code: "rifle", label: "Rifle", file: "rifle.webp?v=2" },
  { code: "sniper", label: "Sniper", file: "sniper.webp?v=2" },
  { code: "knife", label: "Knife", file: "knife.webp?v=2" },
  { code: "tank", label: "Tank", file: "tank.webp?v=2" }
];

async function imageExists(url) {
  try {
    const response = await fetch(url, {
      method: "HEAD",
      redirect: "error",
      signal: AbortSignal.timeout(5000)
    });
    return response.ok;
  } catch {
    return false;
  }
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.setHeader("Cache-Control", "no-store");
    return res.status(405).json({ error: "Method not allowed." });
  }

  try {
    const config = await getGameConfig(api);
    const items = config?.items && typeof config.items === "object" ? config.items : {};
    const candidates = new Map();

    for (const [code, item] of Object.entries(items)) {
      const iconFile = item?.iconImg;
      if (typeof iconFile !== "string" || !/^[a-z0-9_-]+\.webp$/i.test(iconFile)) continue;

      const base = code.replace(/\d+$/, "");
      if (!["helmet", "chest", "pants", "gloves", "boots", "bread"].includes(base)) continue;
      const file = iconFile.replace(/\.webp$/i, ".png") + "?v=1";
      const url = MEDIA_BASE + "/" + file;
      if (!candidates.has(url)) {
        candidates.set(url, {
          code: base,
          label: base.charAt(0).toUpperCase() + base.slice(1),
          src: url
        });
      }
    }

    for (const weapon of weaponAssets) {
      const url = MEDIA_BASE + "/" + weapon.file;
      candidates.set(url, { code: weapon.code, label: weapon.label, src: url });
    }

    const checked = await Promise.all(
      [...candidates.values()].map(async asset => ({ asset, exists: await imageExists(asset.src) }))
    );
    const assets = checked.filter(result => result.exists).map(result => result.asset);

    res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
    return res.status(200).json({ assets, count: assets.length });
  } catch (error) {
    console.error("FORGE game asset lookup failed:", error?.message ?? error);
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({ error: "WarEra game assets are temporarily unavailable." });
  }
}
