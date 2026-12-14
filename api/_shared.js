// Shared helpers for the API routes. Vercel does not expose files whose name
// starts with "_" as routes, so this module is only imported by other routes.
//
// The in-memory cache lives as long as a warm serverless instance. It removes
// repeated WarEra requests for data that rarely changes (countries, game
// config, finished rounds) without changing any response shape.

const MAX_ENTRIES = 500;
const store = new Map();

export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;

// Returns a cached value for `key`, or runs `loader` once and caches its result
// for `ttlMs`. Concurrent callers share the same in-flight request. Failures are
// never cached, so the next call retries.
export function cached(key, ttlMs, loader) {
  const now = Date.now();
  const entry = store.get(key);
  if (entry && entry.expiresAt > now) return entry.promise;

  const promise = Promise.resolve().then(loader);
  store.set(key, { promise, expiresAt: now + ttlMs });
  promise.catch(() => {
    if (store.get(key)?.promise === promise) store.delete(key);
  });

  // Map keeps insertion order, so this drops the oldest entries first.
  for (const storedKey of store.keys()) {
    if (store.size <= MAX_ENTRIES) break;
    if (storedKey !== key) store.delete(storedKey);
  }
  return promise;
}

// All WarEra countries as an array. Country names and codes rarely change.
export function getAllCountries(api) {
  return cached("countries", 30 * MINUTE, async () => {
    const value = await api.country.getAllCountries();
    return Array.isArray(value) ? value : Object.values(value ?? {});
  });
}

// The official game configuration (item catalog, stat ranges, settings).
export function getGameConfig(api) {
  return cached("gameConfig", HOUR, () => api.gameConfig.getGameConfig());
}

// A round that has already finished. Its result can no longer change, so it is
// kept for several hours. Do not use this for the active round.
export function getFinishedRound(api, roundId) {
  return cached("round:" + roundId, 6 * HOUR, () => api.round.getById({ roundId }));
}

// Runs `fn` over `items` with at most `limit` requests in flight. A failed item
// becomes null instead of failing the whole list.
export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      try { out[index] = await fn(items[index], index); } catch { out[index] = null; }
    }
  }));
  return out;
}

// True when the request carries the CRON_SECRET bearer token that Vercel Cron
// (and the scheduled GitHub workflow) sends.
export function isCronRequest(req) {
  const secret = process.env.CRON_SECRET;
  return Boolean(secret) && (req.headers?.authorization || "") === "Bearer " + secret;
}
