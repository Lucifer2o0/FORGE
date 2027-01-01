import test from "node:test";
import assert from "node:assert/strict";
import handler from "../api/sheikhdom-stats.js";
import { isAdmin, signIn as trySignIn } from "../api/_site-stats.js";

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
  if (name === "INCR") { data.set(key, (data.get(key) ?? 0) + 1); return data.get(key); }
  if (name === "DEL") return data.delete(key) ? 1 : 0;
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
const ADMIN = { view: "admin" };
const signIn = (body, more = {}) => call("POST", { query: ADMIN, body, ...more });
const session = res => res.headers["Set-Cookie"].split(";")[0];
const openPage = cookie => call("GET", { query: { ...ADMIN, days: "7" }, headers: { cookie } });
const read = async () => openPage(session(await signIn(PASSWORD)));

test("only an admin's password opens a session, and no password means nobody", async () => {
  delete process.env.ADMIN_KEY;
  assert.equal((await signIn("")).code, 401);
  process.env.ADMIN_KEY = "short:abc";
  assert.equal((await signIn("abc")).code, 401);
  process.env.ADMIN_KEY = "tony:" + PASSWORD + ", ali:another-password";
  assert.equal((await call("GET", { query: ADMIN })).code, 401);
  assert.equal((await signIn("wrong")).headers["Set-Cookie"], undefined);
  assert.equal((await signIn(PASSWORD, { headers: { "sec-fetch-site": "cross-site" } })).code, 401);
  const signed = await signIn(PASSWORD), ali = session(await signIn("another-password"));
  assert.match(signed.headers["Set-Cookie"], /HttpOnly; Secure; SameSite=Strict$/);
  assert.equal((await openPage(session(signed))).code, 200);
  assert.equal((await openPage(ali)).code, 200);
  // A longer end date needs a new signature, and an old session ends by itself.
  assert.equal((await openPage(ali.replace(/=\d/, "=9"))).code, 401);
  assert.equal(isAdmin({ headers: { cookie: ali } }, Date.now() + 8 * 86400000), false);
  // Removing one admin ends only that admin's session.
  process.env.ADMIN_KEY = "tony:" + PASSWORD;
  assert.equal((await openPage(ali)).code, 401);
  assert.equal((await openPage(session(signed))).code, 200);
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
  const id = "69960a20e855fe967a7e1a99", player = { type: "player", id, name: "Tooony" };
  for (const page of ["gear", "gear", "tracker"]) await call("POST", { body: { ...player, page } });
  await call("POST", { body: { ...player, page: "gear", id: "69ed6134628029d73e5a3cc4", name: "Ali\u202e" } });
  await call("POST", { body: { ...player, page: "gear", id: "n|x" } });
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
  assert.deepEqual(body.players, { total: 2, top: [
    { id, name: "Tooony", count: 3, pages: [{ name: "gear", count: 2 }, { name: "tracker", count: 1 }] },
    { id: "69ed6134628029d73e5a3cc4", name: "Ali", count: 1, pages: [{ name: "gear", count: 1 }] }
  ] });
  assert.equal(body.errors.length, 1);
  assert.equal(body.errors[0].count, 2);
  assert.equal(body.errors[0].message, "Bad [token] for #");
  assert.equal(body.days.length, 7);
});

test("ten wrong tries lock the network out, even for the right password", async () => {
  const from = ip => trySignIn({ headers: { "x-forwarded-for": ip }, body: "wrong" });
  for (let i = 0; i < 10; i++) assert.equal((await from("2001:db8:1:2::" + i)).status, 401);
  assert.equal((await trySignIn({ headers: { "x-forwarded-for": "2001:db8:1:2::ff" }, body: PASSWORD })).status, 429);
  assert.equal((await trySignIn({ headers: { "x-forwarded-for": "2001:db8:1:3::1" }, body: PASSWORD })).status, 200);
});
