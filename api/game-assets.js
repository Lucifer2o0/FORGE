import { createAPIClient } from "@wareraprojects/api";

const api = createAPIClient({
  apiKey: process.env.WARERA_API_KEY,
  timeoutMs: 15000
});

const assetSlots = [
  { code: "helmet1", label: "HELMET" },
  { code: "chest1", label: "CHEST" },
  { code: "pants1", label: "PANTS" },
  { code: "gloves1", label: "GLOVES" },
  { code: "boots1", label: "BOOTS" },
  { code: "bread", label: "ITEM" }
];

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed." });
  }

  try {
    const config = await api.gameConfig.getGameConfig();
    const items = config?.items ?? {};
    const assets = assetSlots.map(slot => {
      const icon = items[slot.code]?.iconImg;
      const safeIcon = typeof icon === "string" && (/^https?:\/\//i.test(icon) || (icon.startsWith("/") && !icon.startsWith("//")))
        ? icon
        : null;

      return {
        code: slot.code,
        label: slot.label,
        src: safeIcon
      };
    });

    res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
    return res.status(200).json({ assets });
  } catch (error) {
    console.error("FORGE game asset lookup failed:", error?.message ?? error);
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({ error: "WarEra game assets are temporarily unavailable." });
  }
}
