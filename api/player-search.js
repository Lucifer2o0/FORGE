import { createAPIClient } from "@wareraprojects/api";
import { cached, MINUTE, nextBatch, refuse } from "./_shared.js";

const api = createAPIClient({
  apiKey: process.env.WARERA_API_KEY,
  timeoutMs: 15000
});

function send(res, status, body) {
  res.status(status).setHeader("Cache-Control", status === 200 ? "public, s-maxage=30, stale-while-revalidate=60" : "no-store");
  return res.json(body);
}

async function searchPlayers(query) {
  await nextBatch();
  const ids = await api.search.searchUsers({ searchText: query });
  const uniqueIds = [...new Set(Array.isArray(ids) ? ids : [])].slice(0, 20);

  if (!uniqueIds.length) {
    return { results: [], complete: true };
  }

  await nextBatch();
  // One player that fails to load is left out; the search fails only when all do.
  const lookups = await Promise.allSettled(
    uniqueIds.map(userId => api.user.getUserLite({ userId }))
  );
  if (lookups.every(lookup => lookup.status === "rejected")) throw lookups[0].reason;

  const results = lookups
    .map(lookup => lookup.value)
    .filter(Boolean)
    .filter(user => (user.username || "").toLocaleLowerCase().startsWith(query.toLocaleLowerCase()))
    .map(user => ({
      id: user._id,
      username: user.username,
      avatarUrl: user.avatarUrl ?? null,
      country: user.country ?? null,
      level: user.leveling?.level ?? null,
      militaryRank: user.militaryRank ?? null,
      isActive: user.isActive ?? null
    }));
  return { results, complete: lookups.every(lookup => lookup.status === "fulfilled") };
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return send(res, 405, { error: "Method not allowed." });
  }
  if (refuse(req, res, { params: ["q"], cost: 2 })) return;

  const query = typeof req.query?.q === "string" ? req.query.q.trim() : "";
  if (query.length < 2 || query.length > 40) {
    return send(res, 400, { error: "Enter a username between 2 and 40 characters." });
  }

  try {
    const { results, complete } = await cached("search:" + query.toLocaleLowerCase(), MINUTE, () => searchPlayers(query));
    // Kept short when a player is missing: a new one, or one that failed to load.
    if (!results.length || !complete) return send(res, 200, { results });
    res.setHeader("Cache-Control", "public, s-maxage=600, stale-while-revalidate=1800");
    return res.status(200).json({ results });
  } catch (error) {
    const status = Number(error?.data?.httpStatus ?? error?.cause?.status ?? 502);
    if (status === 429) {
      return send(res, 429, { error: "WarEra API rate limit reached. Please wait and try again." });
    }
    console.error("FORGE player lookup failed:", error?.message ?? error);
    return send(res, 502, { error: "WarEra profile lookup is temporarily unavailable." });
  }
}
