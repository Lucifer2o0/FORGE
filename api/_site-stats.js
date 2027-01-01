import { createHash, timingSafeEqual } from "node:crypto";

// Visits, speed and errors of the site itself, for the private /admin page. pulse.js sends them.
// Kept in Upstash Redis through its REST API, because Vercel Blob allows only 2,000 writes a month on the free plan.
// The free Redis plan allows 500,000 commands a month: a visit costs 6, each page after it 2.
//
// One day (Cairo time) has three keys:
//   site:d:<day>  counters: v|page|country|device, r|source, s|page|milliseconds
//   site:u:<day>  the day's visitors, as a HyperLogLog: it counts them (about 1% off) and cannot list them
//   site:x:<day>  errors: n|id is how many times, i|id the last time it happened

const KEEP_SECONDS = 90 * 24 * 3600;
const MAX_ERROR_FIELDS = 1000;
const PERIODS = [1, 7, 30, 90];
const PAGES = ["home", "gear", "market", "build", "company-optimizer", "player", "war", "tracker", "military-units", "alliances", "country"];
const SOURCES = { google: /(^|\.)google\./, discord: /(^|\.)discord(app)?\.com$/, facebook: /(^|\.)(facebook\.com|fb\.com|messenger\.com)$/, instagram: /(^|\.)instagram\.com$/, reddit: /(^|\.)reddit\.com$/, x: /^(t\.co|(.+\.)?(x|twitter)\.com)$/, youtube: /(^|\.)youtube\.com$/, tiktok: /(^|\.)tiktok\.com$/, telegram: /(^|\.)(t\.me|telegram\.org)$/, warera: /(^|\.)warera\.(io|wiki|tools|app)$/ };

const hash = text => createHash("sha256").update(text).digest("hex");
const cairoDay = at => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(at);
const daysBack = (count, now) => {
  const today = Date.parse(cairoDay(now));
  return Array.from({ length: count }, (_, index) => new Date(today - (count - 1 - index) * 86400000).toISOString().slice(0, 10));
};

const redisUrl = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
async function redis(commands) {
  const response = await fetch(redisUrl() + "/pipeline", {
    method: "POST",
    headers: { Authorization: "Bearer " + (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN) },
    body: JSON.stringify(commands),
    signal: AbortSignal.timeout(5000)
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body?.error ?? "Redis returned " + response.status);
  return body.map(row => { if (row.error) throw new Error(row.error); return row.result; });
}

const header = (req, name) => String(req.headers?.[name] ?? "");
const deviceOf = agent => /Mobi|Android|iPhone|iPad/i.test(agent) ? "phone" : "computer";
const browserOf = agent => [["Edge", /Edg/], ["Opera", /OPR/], ["Samsung", /SamsungBrowser/], ["Firefox", /Firefox|FxiOS/], ["Chrome", /Chrome|CriOS/], ["Safari", /Safari/]].find(([, test]) => test.test(agent))?.[0] ?? "Other";
function sourceOf(from, ownHost) {
  let host;
  try { host = new URL(from).hostname; } catch { return "direct"; }
  if (host === ownHost.split(":")[0]) return null;   // from another page of this site
  return Object.keys(SOURCES).find(name => SOURCES[name].test(host)) ?? "other";
}
// Tokens and ids leave the text, so nothing private is kept and the same error of two players is one error.
const cleanText = (text, size) => String(text ?? "").replace(/wae_[\w-]+/g, "[token]").replace(/[0-9a-f]{24}/gi, "#").replace(/\p{C}/gu, " ").slice(0, size);

// The Redis commands that save one event, or null when it is not a real one.
export function commandsFor(req, event, now = Date.now()) {
  const agent = header(req, "user-agent"), page = { "gear.html": "gear", analyzer: "war" }[event?.page] ?? event?.page;
  if (!PAGES.includes(page) || !agent || /bot|crawl|spider|headless|preview|lighthouse/i.test(agent)) return null;
  const day = cairoDay(now), counters = "site:d:" + day, visitors = "site:u:" + day, errors = "site:x:" + day;
  const country = /^[A-Z]{2}$/.test(header(req, "x-vercel-ip-country")) ? header(req, "x-vercel-ip-country") : "??", device = deviceOf(agent);

  if (event.type === "view") {
    const source = sourceOf(event.from, header(req, "host"));
    const visitor = hash((process.env.ADMIN_KEY ?? "") + header(req, "x-forwarded-for").split(",")[0] + agent);
    return [
      ["HINCRBY", counters, "v|" + page + "|" + country + "|" + device, 1],
      ["PFADD", visitors, visitor],
      ...(event.first && source ? [["HINCRBY", counters, "r|" + source, 1], ["EXPIRE", counters, KEEP_SECONDS], ["EXPIRE", visitors, KEEP_SECONDS]] : [])
    ];
  }
  if (event.type === "speed") {
    if (!(event.ms > 0 && event.ms < 120000)) return null;
    return [["HINCRBY", counters, "s|" + page + "|" + Math.min(Math.ceil(event.ms / 100) * 100, 20000), 1]];
  }
  if (event.type === "error") {
    const message = cleanText(event.message, 300), where = cleanText(event.where, 120), id = hash(message + "|" + where).slice(0, 12);
    if (!message) return null;
    return [
      ["HINCRBY", errors, "n|" + id, 1],
      ["HSET", errors, "i|" + id, JSON.stringify({ message, where, page, country, device, browser: browserOf(agent), at: now })],
      ["EXPIRE", errors, KEEP_SECONDS]
    ];
  }
  return null;
}

export async function recordEvent(req) {
  if (!redisUrl() || process.env.VERCEL_ENV === "preview") return;
  if (!["", "same-origin"].includes(header(req, "sec-fetch-site"))) return;
  const text = typeof req.body === "string" ? req.body : "";
  if (!text || text.length > 4000) return;
  const event = JSON.parse(text), commands = commandsFor(req, event);
  if (!commands) return;
  // Invented errors must not fill the storage.
  if (event.type === "error" && (await redis([["HLEN", commands[0][1]]]))[0] >= MAX_ERROR_FIELDS) return;
  await redis(commands);
}

// True for the password in ADMIN_KEY, which the page sends URL-encoded because a header cannot hold Arabic. Without one, or with a short one, nobody gets in.
export function isAdmin(req) {
  const key = process.env.ADMIN_KEY ?? "";
  return key.length >= 12 && timingSafeEqual(Buffer.from(hash(encodeURIComponent(key))), Buffer.from(hash(header(req, "authorization").replace(/^Bearer /, ""))));
}

const add = (map, key, count) => map.set(key, (map.get(key) ?? 0) + count);
const sorted = map => [...map].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }));
// The time that three of four visits are faster than, as Google measures it.
function speedOf(times) {
  const total = [...times.values()].reduce((sum, count) => sum + count, 0);
  let seen = 0;
  for (const [ms, count] of [...times].sort((a, b) => a[0] - b[0])) if ((seen += count) >= total * 0.75) return { ms, samples: total };
  return null;
}
const pairs = flat => Array.from({ length: flat.length / 2 }, (_, index) => [flat[index * 2], flat[index * 2 + 1]]);

export async function readSiteStats(period, now = Date.now()) {
  if (!redisUrl()) return { connected: false };
  const count = PERIODS.includes(Number(period)) ? Number(period) : 7, days = daysBack(count, now);
  const visitorKeys = days.map(day => "site:u:" + day);
  const rows = await redis([...days.map(day => ["HGETALL", "site:d:" + day]), ...days.map(day => ["HGETALL", "site:x:" + day]), ...visitorKeys.map(key => ["PFCOUNT", key]), ["PFCOUNT", ...visitorKeys]]);

  const pages = new Map(), countries = new Map(), devices = new Map(), sources = new Map(), times = new Map(), pageTimes = new Map(), errors = new Map();
  const perDay = days.map((day, index) => {
    let views = 0, failed = 0;
    for (const [field, value] of pairs(rows[index])) {
      const [kind, name, country, device] = field.split("|"), amount = Number(value);
      if (kind === "v") { views += amount; add(pages, name, amount); add(countries, country, amount); add(devices, device, amount); }
      if (kind === "r") add(sources, name, amount);
      if (kind === "s") {
        if (!pageTimes.has(name)) pageTimes.set(name, new Map());
        add(times, Number(country), amount); add(pageTimes.get(name), Number(country), amount);
      }
    }
    for (const [field, value] of pairs(rows[count + index])) {
      const [kind, id] = field.split("|"), known = errors.get(id) ?? { count: 0 };
      if (kind === "n") { known.count += Number(value); failed += Number(value); }
      else Object.assign(known, JSON.parse(value));   // days go forward, so the last one stays
      errors.set(id, known);
    }
    return { day, visitors: rows[count * 2 + index], views, errors: failed };
  });
  return {
    connected: true, days: perDay,
    totals: { visitors: rows.at(-1), views: perDay.reduce((sum, day) => sum + day.views, 0), errors: perDay.reduce((sum, day) => sum + day.errors, 0), speed: speedOf(times) },
    pages: sorted(pages).map(page => ({ ...page, speed: speedOf(pageTimes.get(page.name) ?? new Map()) })),
    countries: sorted(countries), devices: sorted(devices), sources: sorted(sources),
    errors: [...errors.values()].filter(error => error.message).sort((a, b) => b.at - a.at).slice(0, 50)
  };
}
