import test from "node:test";
import assert from "node:assert/strict";
import { addLook, emptyEntry, pack, pillDays, scanPills, unpack } from "../api/_pill-log.js";
import { mayHaveFought } from "../api/_player-stats.js";
import { dailyChanges } from "../api/_country-stats.js";

const HOUR = 3600000, at = text => Date.parse(text + "Z"), stats = { buffDurationHours: 8, debuffDurationHours: 15.5 };
const boost = end => ({ buffs: { buffCodes: ["cocain"], buffEndAt: new Date(end).toISOString() } });
const weak = end => ({ buffs: { debuffCodes: ["cocain"], debuffEndAt: new Date(end).toISOString() } });
const states = (entry, now, count) => pillDays(entry, now, count).map(row => row.state);

test("the first look knows only the last 23.5 hours: older days stay unknown", () => {
  const now = at("2026-12-28T12:00:00");
  assert.deepEqual(states(addLook(emptyEntry, {}, stats, now), now, 3), ["unknown", "unknown", "none"]);
  const taken = at("2026-12-27T20:00:00");
  assert.deepEqual(states(addLook(emptyEntry, weak(taken + 23.5 * HOUR), stats, now), now, 3), ["unknown", "taken", "none"]);
});

test("the same pill seen twice, as boost and as weakness, counts once", () => {
  const taken = at("2026-12-28T06:00:00");
  let entry = addLook(emptyEntry, boost(taken + 8 * HOUR), stats, taken + 2 * HOUR);
  entry = addLook(entry, weak(taken + 23.5 * HOUR + 500), stats, taken + 10 * HOUR);
  assert.deepEqual(entry.pills, [taken]);
  assert.equal(entry.seen.length, 1);
});

test("looks less than 23.5 hours apart leave no gap, and a longer pause is unknown", () => {
  let entry = emptyEntry;
  for (const time of ["2026-12-24T23:50:00", "2026-12-25T20:00:00", "2026-12-26T18:00:00", "2026-12-28T12:00:00"]) entry = addLook(entry, {}, stats, at(time));
  assert.deepEqual(states(entry, at("2026-12-28T12:00:00"), 5), ["unknown", "none", "unknown", "unknown", "none"]);
  // A pill taken after a long pause: the pause itself could hide another one.
  const taken = at("2026-12-30T01:00:00"), late = addLook(entry, boost(taken + 8 * HOUR), stats, taken + HOUR);
  assert.deepEqual(states(late, taken + HOUR, 3), ["unknown", "unknown", "taken"]);
});

test("money can go down, and only days without damage are skipped", () => {
  assert.deepEqual(dailyChanges([{ day: "2026-12-26", value: 100 }, { day: "2026-12-27", value: 90 }], 95, "2026-12-28"), [{ day: "2026-12-27", value: -10 }, { day: "2026-12-28", value: 5 }]);
  const battle = { from: at("2026-12-25T20:00:00"), to: at("2026-12-26T09:00:00") };
  assert.equal(mayHaveFought(battle, new Set(["2026-12-25", "2026-12-26"])), false);
  assert.equal(mayHaveFought(battle, new Set(["2026-12-25"])), true);
});

test("a player who was offline took nothing, however long nobody looked", () => {
  const offline = { dates: { lastConnectionAt: "2026-12-24T10:00:00Z" } }, entry = addLook(emptyEntry, offline, stats, at("2026-12-28T12:00:00"));
  assert.deepEqual(states(entry, at("2026-12-28T12:00:00"), 5), ["unknown", "none", "none", "none", "none"]);
});

test("a scan saves every listed player once, and a broken file is not overwritten", async () => {
  const files = new Map(), soon = new Date(Date.now() + HOUR).toISOString(), ids = ["a", "b", "c"].map(letter => letter.repeat(24));
  const store = { read: async path => files.get(path) ?? null, write: async (path, body) => { files.set(path, body); } };
  const api = {
    gameConfig: { getGameConfig: async () => ({ items: { cocain: { flatStats: stats } } }) },
    country: { getAllCountries: async () => [{ _id: "eg" }] },
    user: {
      getUsersByCountry: async ({ cursor }) => (cursor ? { items: [{ _id: ids[2] }] } : { items: [{ _id: ids[0] }, { _id: ids[1] }], nextCursor: "2" }),
      getUserLite: async ({ userId }) => { if (userId === ids[1]) throw new Error("down"); return { _id: userId, ...(userId === ids[0] ? { buffs: { buffCodes: ["cocain"], buffEndAt: soon } } : {}) }; }
    }
  };
  const scan = await scanPills(api, store);
  assert.deepEqual([scan.players, scan.missed, scan.onPill, scan.failed], [2, 1, 1, 0]);
  await scanPills(api, store);
  const saved = Object.assign({}, ...[...files.values()].map(body => unpack(body).players));
  assert.deepEqual(Object.keys(saved).sort(), [ids[0], ids[2]]);
  assert.equal(saved[ids[0]].pills.length, 1);
  const [path] = files.keys();
  files.set(path, Buffer.from("broken"));
  assert.equal((await scanPills(api, store)).failed, 1);
  assert.equal(String(files.get(path)), "broken");
  assert.deepEqual(unpack(pack({ since: null, players: { x: { pills: [HOUR], seen: [[0, HOUR]] } } })), { since: null, players: { x: { pills: [HOUR], seen: [[0, HOUR]] } } });
});
