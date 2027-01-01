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
  if (entry && entry.expiresAt > now) {
    // Moved to the end, so entries in use (game config, countries) are dropped last.
    store.delete(key);
    store.set(key, entry);
    return entry.promise;
  }

  const promise = Promise.resolve().then(loader);
  store.set(key, { promise, expiresAt: now + ttlMs });
  promise.catch(() => {
    if (store.get(key)?.promise === promise) store.delete(key);
  });

  // Map keeps insertion order, so this drops the entries unused for longest.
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

// WarEra counts a batch of calls as one request, and calls made in the same tick
// become one batch. Awaiting this before a group of calls lets different visitors
// share a batch: a quiet instance goes at once, a busy one every BATCH_GAP.
const BATCH_GAP = 250;
let lastBatchAt = 0;
let pendingBatch = null;
export function nextBatch() {
  const wait = lastBatchAt + BATCH_GAP - Date.now();
  if (!pendingBatch && wait <= 0) {
    lastBatchAt = Date.now();
    return Promise.resolve();
  }
  pendingBatch ??= new Promise(resolve => setTimeout(() => {
    pendingBatch = null;
    lastBatchAt = Date.now();
    resolve();
  }, wait));
  return pendingBatch;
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

// Request guard for the public routes. Unknown query parameters are refused,
// because each new URL would skip the CDN cache and reach WarEra again. Each
// visitor also gets a budget per minute; expensive routes cost more of it.
// The budget lives in one warm instance, so it slows abuse down but does not
// replace a Vercel Firewall rate limit.
const BUDGET_PER_MINUTE = 120;
const MAX_VISITORS = 5000;
const visitors = new Map();

// Vercel overwrites x-forwarded-for with the real client address.
export function clientIp(req) {
  const forwarded = req.headers?.["x-forwarded-for"];
  return (typeof forwarded === "string" ? forwarded.split(",")[0].trim() : "") || "unknown";
}

// Returns true when the request was refused and the response already sent.
export function refuse(req, res, { params = [], cost = 1 } = {}) {
  if (Object.keys(req.query ?? {}).some(key => !params.includes(key))) {
    res.setHeader("Cache-Control", "no-store");
    res.status(400).json({ error: "Unknown query parameter." });
    return true;
  }
  if (isCronRequest(req)) return false;

  const now = Date.now();
  const ip = clientIp(req);
  let visitor = visitors.get(ip);
  if (!visitor || visitor.resetAt <= now) {
    visitors.delete(ip);
    visitor = { used: 0, resetAt: now + MINUTE };
    visitors.set(ip, visitor);
    // Oldest first, so the map cannot grow without limit.
    for (const key of visitors.keys()) {
      if (visitors.size <= MAX_VISITORS) break;
      visitors.delete(key);
    }
  }
  visitor.used += cost;
  if (visitor.used <= BUDGET_PER_MINUTE) return false;
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Retry-After", String(Math.ceil((visitor.resetAt - now) / 1000)));
  res.status(429).json({ error: "Too many requests. Please wait a minute and try again." });
  return true;
}

// True when the request carries the CRON_SECRET bearer token that Vercel Cron
// (and the scheduled GitHub workflow) sends.
export function isCronRequest(req) {
  const secret = process.env.CRON_SECRET;
  return Boolean(secret) && (req.headers?.authorization || "") === "Bearer " + secret;
}
