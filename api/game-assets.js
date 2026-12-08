import { createAPIClient } from "@wareraprojects/api";

const api = createAPIClient({
  apiKey: process.env.WARERA_API_KEY,
  timeoutMs: 15000
});

function safeImageUrl(value) {
  return typeof value === "string" &&
    (/^https?:\/\//i.test(value) || (value.startsWith("/") && !value.startsWith("//")))
    ? value
    : null;
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.setHeader("Cache-Control", "no-store");
    return res.status(405).json({ error: "Method not allowed." });
  }

  try {
    const config = await api.gameConfig.getGameConfig();
    const items = config?.items && typeof config.items === "object" ? config.items : {};
    const assets = Object.entries(items)
      .map(([code, item]) => ({
        code,
        label: code.replace(/([A-Z])/g, " $1").toUpperCase(),
        type: typeof item?.type === "string" ? item.type : null,
        rarity: typeof item?.rarity === "string" ? item.rarity : null,
        src: safeImageUrl(item?.iconImg)
      }))
      .filter(asset => asset.src);

    res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
    const entries = Object.entries(items);
    const gearCodes = ["helmet1", "chest1", "pants1", "gloves1", "boots1", "bread", "gun", "rifle", "sniper", "knife", "tank"];
    const sample = gearCodes.map(code => {
      const item = items[code];
      return {
        code,
        fields: item && typeof item === "object" ? Object.keys(item) : [],
        iconImgType: typeof item?.iconImg,
        iconImgLength: typeof item?.iconImg === "string" ? item.iconImg.length : null,
        iconImgPreview: typeof item?.iconImg === "string" ? item.iconImg.slice(0, 180) : null,
        iconComponent: item?.IconComponent ?? null
      };
    });
    return res.status(200).json({ assets, count: assets.length, itemCount: entries.length, sample });
  } catch (error) {
    console.error("FORGE game asset lookup failed:", error?.message ?? error);
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({ error: "WarEra game assets are temporarily unavailable." });
  }
}
