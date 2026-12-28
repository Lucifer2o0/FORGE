import test from "node:test";
import assert from "node:assert/strict";
import { dailyDamage, growthSince, membersOn, rankEnemies } from "../api/_alliance-stats.js";

// 2026-12-20 is a Sunday; the game's week restarts on Monday the 21st.
const weekly = [{ day: "2026-12-19", value: 100 }, { day: "2026-12-20", value: 130 }, { day: "2026-12-21", value: 25 }, { day: "2026-12-22", value: 65 }];

test("a day is the growth of the weekly total, which restarts on Monday", () => {
  assert.deepEqual(dailyDamage({ weekly, changes: [], members: [], countries: new Map() }),
    [{ day: "2026-12-20", damage: 30 }, { day: "2026-12-21", damage: 25 }, { day: "2026-12-22", damage: 40 }]);
});

test("a missing save leaves out the days that cannot be known", () => {
  const days = dailyDamage({ weekly: [weekly[0], weekly[3]], changes: [], members: [], countries: new Map() });
  assert.deepEqual(days, []);
});

test("the day a country joins counts its damage of that day only", () => {
  const changes = [{ day: "2026-12-20", at: 1, country: "b", joined: true }];
  const countries = new Map([["a", new Map([["2026-12-19", 500], ["2026-12-20", 520]])], ["b", new Map([["2026-12-19", 9000], ["2026-12-20", 9007]])]]);
  const input = { weekly, changes, members: ["a", "b"], countries };
  assert.equal(dailyDamage(input)[0].damage, 27);
  assert.equal(dailyDamage({ ...input, countries: new Map() }).some(row => row.day === "2026-12-20"), false);
});

test("members of an earlier day are today's members with the later changes undone", () => {
  const changes = [
    { day: "2026-12-20", at: 1, country: "b", joined: true }, { day: "2026-12-22", at: 2, country: "b", joined: false },
    { day: "2026-12-22", at: 3, country: "c", joined: true }
  ];
  assert.deepEqual(membersOn("2026-12-22", ["a", "c"], changes), ["a", "c"]);
  assert.deepEqual(membersOn("2026-12-21", ["a", "c"], changes).sort(), ["a", "b"]);
  assert.deepEqual(membersOn("2026-12-19", ["a", "c"], changes), ["a"]);
});

test("enemies are the outsiders that members attacked, most battles first", () => {
  const battle = (attacker, defender, type = "war") => ({ type, attacker: { country: attacker }, defender: { country: defender } });
  const rows = rankEnemies([battle("a", "x"), battle("a", "y"), battle("b", "y", "resistance"), battle("x", "a"), battle("a", "b")], new Set(["a", "b"]), new Map([["y", 1]]));
  assert.deepEqual(rows, [{ countryId: "y", attacks: 1, revolts: 1, sworn: 1 }, { countryId: "x", attacks: 1, revolts: 0, sworn: 0 }]);
});

test("growth since joining starts from the save before the join day", () => {
  const history = [{ day: "2026-12-24", value: 100, rank: 9 }, { day: "2026-12-25", value: 130, rank: 8 }, { day: "2026-12-26", value: 170, rank: 7 }];
  const growth = growthSince(history, 175, "2026-12-25", "2026-12-27");
  assert.equal(growth.total, 75);
  assert.equal(growth.complete, true);
  assert.deepEqual(growth.days, [{ day: "2026-12-25", value: 30 }, { day: "2026-12-26", value: 40 }, { day: "2026-12-27", value: 5 }]);
  const older = growthSince(history, 175, "2026-01-01", "2026-12-27");
  assert.deepEqual([older.total, older.complete, older.from], [75, false, "2026-12-25"]);
  assert.equal(growthSince([], 175, "2026-01-01", "2026-12-27"), null);
});
