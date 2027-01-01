import test from "node:test";
import assert from "node:assert/strict";
import handler from "../api/sheikhdom-stats.js";

// A small Redis behind the REST address that the route calls.
const data = new Map();
const open = (key, make) => data.get(key) ?? data.set(key, make()).get(key);
const run = ([name, key, ...rest]) => {
  if (name === "HINCRBY") { const map = open(key, () => new Map()); map.set(rest[0], String(Number(map.get(rest[0]) ?? 0) + rest[1])); return 1; }
  if (name === "HSET") { open(key, () => new Map()).set(rest[0], rest[1]); return 1; }
  if (name === "HLEN") return data.get(key)?.size ?? 0;
  if (name === "HGETALL") return [...(data.get(key) ?? [])].flat();
  if (name === "PFADD") { open(key, () => new Set()).add(rest[0]); return 1; }
  if (name === "PFCOUNT") return new Set([key, ...rest].flatMap(item => [...(data.get(item) ?? [])])).size;
  if (name === "EXPIRE") return 1;
  throw new Error("Unknown command " + name);
};
globalThis.fetch = async (url, { body }) => { assert.equal(url, "https://redis.test/pipeline"); return Response.json(JSON.parse(body).map(command => ({ result: run(command) }))); };

const PASSWORD = "كلمة سر طويلة+%";
let visitor = 0;
async function call(method, { body, ip = "10.0.0." + ++visitor, query = {}, headers = {} } = {}) {
  const res = { headers: {}, setHeader(name, value) { this.headers[name] = value; }, status(code) { this.code = code; return this; }, json(value) { this.body = value; return this; }, end() { return this; } };
  await handler({ method, query: { view: "site", ...query }, body: typeof body === "object" ? JSON.stringify(body) : body, headers: { "x-forwarded-for": ip, "user-agent": "Mozilla/5.0 (iPhone) Safari", "x-vercel-ip-country": "EG", host: "forge.test", ...headers } }, res);
  return res;
}
const read = () => call("GET", { query: { days: "7" }, headers: { authorization: "Bearer " + encodeURIComponent(PASSWORD) } });

test("nobody gets in without the password, or when none is set", async () => {
  delete process.env.ADMIN_KEY;
  assert.equal((await call("GET", { headers: { authorization: "Bearer " } })).code, 401);
  process.env.ADMIN_KEY = PASSWORD;
  assert.equal((await call("GET")).code, 401);
  assert.equal((await call("GET", { headers: { authorization: "Bearer wrong" } })).code, 401);
  const guesses = [];
  for (let i = 0; i < 13; i++) guesses.push((await call("GET", { ip: "10.9.9.9" })).code);
  assert.equal(guesses.at(-1), 429);
});

test("without storage the site still answers and the page says so", async () => {
  assert.equal((await call("POST", { body: { type: "view", page: "home" } })).code, 204);
  assert.deepEqual((await read()).body, { connected: false });
});

test("visits, speed and errors are counted; tokens, bots and invented pages are not kept", async () => {
  process.env.KV_REST_API_URL = "https://redis.test";
  const ip = "10.1.1.1";
  await call("POST", { ip, body: { type: "view", page: "home", first: true, from: "https://www.google.com/" } });
  await call("POST", { ip, body: { type: "view", page: "war" } });
  await call("POST", { body: { type: "view", page: "war", first: true, from: "https://forge.test/x" } });
  for (const ms of [900, 1000, 1100, 9000]) await call("POST", { body: { type: "speed", page: "war", ms } });
  const error = { type: "error", page: "player", message: "Bad wae_secret123 for 69960a20e855fe967a7e1a99", where: "/app.js:5" };
  await call("POST", { body: error });
  await call("POST", { body: { ...error, message: "Bad wae_other for 69ed6134628029d73e5a3cc4" } });
  await call("POST", { body: { type: "view", page: "<script>" } });
  await call("POST", { body: "not json" });
  await call("POST", { body: "null" });
  await call("POST", { body: { type: "view", page: "home" }, headers: { "user-agent": "Googlebot" } });
  await call("POST", { body: { type: "view", page: "home" }, headers: { "sec-fetch-site": "cross-site" } });

  const { code, body, headers } = await read();
  assert.equal(code, 200);
  assert.equal(headers["Cache-Control"], "private, no-store");
  assert.deepEqual(body.totals, { visitors: 2, views: 3, errors: 2, speed: { ms: 1100, samples: 4 } });
  assert.deepEqual(body.pages.map(page => [page.name, page.count]), [["war", 2], ["home", 1]]);
  assert.deepEqual(body.countries, [{ name: "EG", count: 3 }]);
  assert.deepEqual(body.devices, [{ name: "phone", count: 3 }]);
  assert.deepEqual(body.sources, [{ name: "google", count: 1 }]);
  assert.equal(body.errors.length, 1);
  assert.equal(body.errors[0].count, 2);
  assert.equal(body.errors[0].message, "Bad [token] for #");
  assert.equal(body.days.length, 7);
});
