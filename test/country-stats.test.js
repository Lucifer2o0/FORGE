import test from "node:test";
import assert from "node:assert/strict";
import { countPills, dailyGains, relationsOf } from "../api/_country-stats.js";

const HOUR = 3600000, now = Date.parse("2026-12-28T12:00:00Z"), at = hours => new Date(now + hours * HOUR).toISOString();

test("a day is the growth since the save of the day before", () => {
  const history = [{ day: "2026-12-24", value: 100 }, { day: "2026-12-25", value: 130 }, { day: "2026-12-27", value: 190 }];
  assert.deepEqual(dailyGains(history, 200, "2026-12-28"), [{ day: "2026-12-25", value: 30 }, { day: "2026-12-28", value: 10 }], "the 27th is unknown: there is no save of the 26th");
  assert.deepEqual(dailyGains(history, null, "2026-12-28"), [{ day: "2026-12-25", value: 30 }]);
  assert.deepEqual(dailyGains([], 200, "2026-12-28"), []);
});

test("allies share the alliance or a pact; enemies are at war or sworn, from either side", () => {
  const other = (_id, damage, more = {}) => ({ _id, name: _id, code: "xx", rankings: { weeklyCountryDamages: { value: damage } }, warsWith: [], ...more });
  const country = { _id: "me", allies: ["old"], defensivePacts: ["pact", "both"], warsWith: ["war"], enemy: "sworn" };
  const countries = [country, other("old", 9), other("pact", 1), other("both", 2), other("mate", 3), other("war", 1), other("attacker", 5, { warsWith: ["me"] }), other("sworn", 0), other("hater", 0, { enemy: "me" })];
  const { allies, enemies } = relationsOf(country, countries, new Set(["me", "both", "mate"]), [{ partner: "pact", bonusPercent: 9 }]);
  assert.deepEqual(allies.map(row => [row.id, row.alliance, row.pact, row.pactBonus]), [["mate", true, false, null], ["both", true, true, null], ["pact", false, true, 9]]);
  assert.deepEqual(enemies.map(row => [row.id, row.sworn, row.war]), [["sworn", true, false], ["hater", true, false], ["attacker", false, true], ["war", false, true]]);
});

test("a pill counts while it works and while its weakness lasts", () => {
  const user = (_id, buffs, damage = 0) => ({ _id, username: _id, buffs, dates: { lastConnectionAt: at(-1) }, rankings: { weeklyUserDamages: { value: damage } } });
  const pills = countPills([
    user("on", { buffCodes: ["cocain"], buffEndAt: at(3) }, 5), user("over", { buffCodes: ["cocain"], buffEndAt: at(-1) }),
    user("weak", { debuffCodes: ["cocain"], debuffEndAt: at(2) }, 7), user("none"), null
  ], { buffDurationHours: 8, debuffDurationHours: 15.5 }, now);
  assert.deepEqual([pills.players, pills.missing, pills.online, pills.debuff], [4, 1, 4, 1]);
  assert.deepEqual(pills.ends, [now + 3 * HOUR]);
  assert.deepEqual(pills.fighters.map(row => [row.id, row.pill]), [["weak", "debuff"], ["on", "active"]]);
});
