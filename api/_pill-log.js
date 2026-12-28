import { gunzipSync, gzipSync } from "node:zlib";
import { createAPIClient } from "@wareraprojects/api";
import { get, put } from "@vercel/blob";
import { cached, getAllCountries, getGameConfig, HOUR, mapLimit, MINUTE } from "./_shared.js";
import { dayOf, finite, idOf, list, time } from "./_alliance-stats.js";
import { pillWindow } from "./_battle-session.js";

// The days each player of the game took a pill. WarEra keeps no history of it: a player only shows the boost of the
// last pill (8 hours) and then its weakness (15.5 hours). So one look at a player tells everything about the 23.5
// hours before it. Three times a day a Vercel Cron job (/api/player-profile?view=pill-scan) looks at every player
// who was online in the last week, about 22,000, and saves what it saw. Nobody has to open a page for it.
// Time that no look covers stays unknown, it is never counted as a day without a pill.
//
// Vercel Hobby closes the storage for 30 days when a month has more than 2,000 writes or 10 GB of reads, so there
// are few files, they are packed, and only the scan writes. A scan costs SHARDS writes.

const DAY = 24 * HOUR;
const KEEP_DAYS = 35;
const SHARDS = 8;
const TIME_LIMIT = 255 * 1000;   // Vercel stops the function at 300 seconds, its default
const SCAN_RATE = 250;           // requests a minute: half of what the key allows, the rest is for visitors
const CONNECTED_MARGIN = 6 * HOUR;

export const emptyEntry = { pills: [], seen: [] };

// Adds one look at a player. pills: when each was taken. seen: [from, to] spans in which every pill is known.
export function addLook(entry, user, stats, now) {
  const span = ((finite(stats?.buffDurationHours) ?? 0) + (finite(stats?.debuffDurationHours) ?? 0)) * HOUR;
  if (!span) return entry;
  const pill = pillWindow(user?.buffs, stats, now), oldest = now - KEEP_DAYS * DAY, online = time(user?.dates?.lastConnectionAt);
  // A player who has not been online took nothing since then. The margin is for a visit that lasted.
  const from = pill?.from ?? Math.min(now - span, Number.isFinite(online) ? online + CONNECTED_MARGIN : Infinity);
  // The game's times can differ by a moment between two looks at the same pill.
  const pills = pill && !entry.pills.some(at => Math.abs(at - from) < span / 2) ? [...entry.pills, from] : entry.pills;
  const last = entry.seen.at(-1), known = last && from - last[1] <= (pill ? span : 0);
  const seen = known ? [...entry.seen.slice(0, -1), [last[0], Math.max(now, last[1])]] : [...entry.seen, [from, now]];
  return { ...entry, pills: pills.filter(at => at >= oldest).sort((a, b) => a - b), seen: seen.filter(([, to]) => to >= oldest) };
}

// One row for each day (UTC): "taken", "none", or "unknown" when a part of the day was not seen.
export function pillDays(entry, now, count = 30) {
  const start = Date.parse(dayOf(now));
  return Array.from({ length: count }, (_, index) => {
    const from = start - (count - 1 - index) * DAY, to = Math.min(from + DAY, now), pills = entry.pills.filter(at => at >= from && at < from + DAY);
    // A look can be a few minutes older than the page.
    const whole = entry.seen.some(span => span[0] <= from && span[1] >= to - 10 * MINUTE);
    return { day: dayOf(from), state: pills.length ? "taken" : whole ? "none" : "unknown", at: pills.map(at => new Date(at).toISOString()) };
  });
}

// ---- Storage ----

const shardOf = userId => parseInt(userId.slice(-6), 16) % SHARDS;
const pathOf = shard => "players/pills-v1-" + shard + ".json.gz";

const blobStore = {
  async read(path) {
    const blob = await get(path, { access: "private", useCache: false });
    if (!blob) return null;
    if (blob.statusCode !== 200) throw new Error("Pill log read returned " + blob.statusCode);
    return Buffer.from(await new Response(blob.stream).arrayBuffer());
  },
  write: (path, body) => put(path, body, { access: "private", addRandomSuffix: false, allowOverwrite: true, contentType: "application/gzip", cacheControlMaxAge: 60 })
};

// In a file: { since, players: { id: [[pills], [from, to, from, to…]] } }, all in minutes.
export function pack({ since, players }) {
  const minutes = ms => Math.round(ms / MINUTE);
  return gzipSync(JSON.stringify({ since, players: Object.fromEntries(Object.entries(players).map(([id, entry]) => [id, [entry.pills.map(minutes), entry.seen.flat().map(minutes)]])) }));
}
export function unpack(body) {
  const data = JSON.parse(gunzipSync(body));
  if (!data?.players || typeof data.players !== "object") throw new Error("Pill log has an unexpected format.");
  return { since: data.since, players: Object.fromEntries(Object.entries(data.players).map(([id, [pills, seen]]) => [id, {
    pills: pills.map(at => at * MINUTE), seen: Array.from({ length: seen.length / 2 }, (_, index) => [seen[index * 2] * MINUTE, seen[index * 2 + 1] * MINUTE])
  }])) };
}
// Only a missing file is an empty log. A file that cannot be read stops the scan of its players, so it is never lost.
const readShard = async (store, shard) => {
  const body = await store.read(pathOf(shard));
  return body ? unpack(body) : { since: null, players: {} };
};

// The log of one player with the present look in it. `since`: when the saving began, null before the first scan.
export async function openPillLog(user, stats, now) {
  const shard = shardOf(user._id);
  const log = await cached("pillLog:" + shard, 10 * MINUTE, () => readShard(blobStore, shard)).catch(error => {
    console.warn("Pill log unavailable:", error?.message ?? error);
    return { since: null, players: {} };
  });
  const entry = Object.hasOwn(log.players, user._id) ? log.players[user._id] : emptyEntry;
  return { entry: addLook(entry, user, stats, now), since: log.since };
}

// ---- The scan ----

// WarEra lists the players of a country who were online in about the last week.
async function allPlayers(api) {
  const ids = new Set();
  await mapLimit(await getAllCountries(api), 200, async country => {
    let cursor;
    do {
      const answer = await api.user.getUsersByCountry({ countryId: country._id, limit: 100, ...(cursor ? { cursor } : {}) });
      list(answer).map(idOf).filter(Boolean).forEach(id => ids.add(id));
      cursor = answer?.nextCursor;
    } while (cursor);
  });
  return [...ids];
}

export async function scanPills(api = createAPIClient({ apiKey: process.env.WARERA_API_KEY, timeoutMs: 20000, ...(process.env.WARERA_API_KEY ? { rateLimit: SCAN_RATE } : {}) }), store = blobStore, limit = TIME_LIMIT) {
  const started = Date.now(), stats = (await getGameConfig(api))?.items?.cocain?.flatStats;
  if (!finite(stats?.buffDurationHours)) throw new Error("The game config has no pill durations.");
  const groups = Array.from({ length: SHARDS }, () => []);
  for (const id of await allPlayers(api)) groups[shardOf(id)].push(id);
  const result = { players: 0, missed: 0, onPill: 0, saved: 0, failed: 0, bytes: 0 };
  // Another group is first each time, so a scan that runs out of time does not always skip the same players.
  const first = Math.floor(started / (8 * HOUR)) % SHARDS;
  for (let step = 0; step < SHARDS; step++) {
    const shard = (first + step) % SHARDS;
    if (step && (Date.now() - started) * (step + 1) / step > limit) { result.failed += SHARDS - step; break; }
    try {
      const looks = await mapLimit(groups[shard], 500, async userId => ({ userId, user: await api.user.getUserLite({ userId }), at: Date.now() }));
      const log = await readShard(store, shard), oldest = Date.now() - KEEP_DAYS * DAY;
      for (const look of looks) {
        if (!look?.user) { result.missed++; continue; }
        const entry = addLook(Object.hasOwn(log.players, look.userId) ? log.players[look.userId] : emptyEntry, look.user, stats, look.at);
        log.players[look.userId] = entry;
        result.players++;
        if (pillWindow(look.user.buffs, stats, look.at)) result.onPill++;
      }
      for (const [id, entry] of Object.entries(log.players)) if (!(entry.seen.at(-1)?.[1] >= oldest)) delete log.players[id];
      const body = pack({ since: log.since ?? new Date(started).toISOString(), players: log.players });
      await store.write(pathOf(shard), body);
      result.saved++; result.bytes += body.length;
    } catch (error) {
      result.failed++;
      console.error("Pill scan of group " + shard + " failed:", error?.message ?? error);
    }
  }
  return { ...result, seconds: Math.round((Date.now() - started) / 1000) };
}
