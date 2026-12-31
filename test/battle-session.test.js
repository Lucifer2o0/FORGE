import test from "node:test";
import assert from "node:assert/strict";
import { damageCeiling, pillWindow, sumWindow, wealthToday } from "../api/_battle-session.js";

const HOUR = 3600000, now = Date.parse("2026-12-27T10:00:00Z");
const at = hours => new Date(now + hours * HOUR).toISOString();
const stats = { buffDurationHours: 8, debuffDurationHours: 15.5 };

test("pill window starts when the pill was taken", () => {
  assert.deepEqual(pillWindow({ buffCodes: ["cocain"], buffEndAt: at(5) }, stats, now), { state: "active", from: now - 3 * HOUR, to: now, until: now + 5 * HOUR });
  const debuff = pillWindow({ debuffCodes: ["cocain"], debuffEndAt: at(3) }, stats, now);
  assert.equal(debuff.from, now - 20.5 * HOUR);
  assert.equal(debuff.to, now - 12.5 * HOUR);
  assert.equal(pillWindow(undefined, stats, now), null);
  assert.equal(pillWindow({ buffCodes: ["cocain"], buffEndAt: at(-1) }, stats, now), null);
});

test("damage that crosses the edge of the window is unsure, and the daily total limits it", () => {
  const window = { from: 100, to: 200 };
  const fights = [
    { battle: "inside", parts: [{ first: 110, last: 150, damage: 10 }] },
    { battle: "crosses", parts: [{ first: 90, last: 120, damage: 7 }, { first: 130, last: 140, damage: 2 }] },
    { battle: "before", parts: [{ first: 10, last: 50, damage: 99 }] }
  ];
  const open = sumWindow(fights, window);
  assert.equal(open.damage, 19);
  assert.equal(open.unsure, 7);
  assert.deepEqual(open.battles.map(row => row.battle), ["inside", "crosses"]);
  assert.equal(sumWindow(fights, window, 12).damage, 12);
  assert.equal(sumWindow(fights, window, 12).unsure, 0);
});

test("damage ceiling uses the last day before the window", () => {
  const history = [{ day: "2026-12-25", value: 100 }, { day: "2026-12-26", value: 150 }];
  assert.equal(damageCeiling(170, history, Date.parse("2026-12-26T12:00:00Z")), 70);
  assert.equal(damageCeiling(170, history, Date.parse("2026-12-27T01:00:00Z")), 20);
  assert.equal(damageCeiling(170, [], now), null);
});

test("wealth is compared with yesterday only", () => {
  const history = [{ day: "2026-12-25", value: 50 }, { day: "2026-12-26", value: 100 }];
  assert.equal(wealthToday(80, history, "2026-12-27"), -20);
  assert.equal(wealthToday(80, history, "2026-12-28"), null);
  assert.equal(wealthToday(undefined, history, "2026-12-27"), null);
});
