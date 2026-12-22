import { createAPIClient } from "@wareraprojects/api";
import { getGameConfig, refuse } from "./_shared.js";

const api = createAPIClient({
  apiKey: process.env.WARERA_API_KEY,
  timeoutMs: 15000
});

// Same rule the WarEra client uses: `${media}/itemsv2/${iconImg || code + ".webp"}?v=4`.
const MEDIA_BASE = "https://media.warera.io/images/itemsv2";
const MEDIA_VERSION = "v=4";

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
  if (refuse(req, res, { params: [] })) return;

  try {
    const config = await getGameConfig(api);
    const items = config?.items && typeof config.items === "object" ? config.items : {};
    const candidates = new Map();

    for (const [key, item] of Object.entries(items)) {
      const code = typeof item?.code === "string" ? item.code : key;
      if (!/^[A-Za-z0-9]+$/.test(code)) continue;
      const iconFile = typeof item?.iconImg === "string" && /^[A-Za-z0-9_-]+\.webp$/.test(item.iconImg) ? item.iconImg : code + ".webp";
      const url = MEDIA_BASE + "/" + iconFile + "?" + MEDIA_VERSION;
      candidates.set(code, {
        code,
        label: code.replace(/([A-Z])/g, " $1").replace(/^./, c => c.toUpperCase()),
        type: item?.type ?? null,
        rarity: item?.rarity ?? null,
        src: url
      });
    }

    // Many codes share one picture (helmet1..helmet6 all use helmet.webp), so check each file once.
    const fileChecks = new Map();
    for (const asset of candidates.values()) {
      if (!fileChecks.has(asset.src)) fileChecks.set(asset.src, imageExists(asset.src));
    }
    const checked = await Promise.all(
      [...candidates.values()].map(async asset => ({ asset, exists: await fileChecks.get(asset.src) }))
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
