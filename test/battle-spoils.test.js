import test from "node:test";
import assert from "node:assert/strict";
import { loadBattleSpoils, thinLadder } from "../api/_battle-spoils.js";

test("a thinned ladder keeps the top ranks and the last one", () => {
  const rows = Array.from({ length: 300 }, (_, i) => ({ rank: i + 1, damage: 1000 - i }));
  const thin = thinLadder(rows);
  assert.deepEqual(thin.slice(0, 5).map(r => r.rank), [1, 2, 3, 4, 5]);
  assert.equal(thin.at(-1).rank, 300);
  assert.ok(thin.length < 40);
  assert.deepEqual(thinLadder([]), []);
});

test("reads the ranking past the first 100 players", async () => {
  const page = start => Array.from({ length: 100 }, (_, i) => ({ rank: start + i + 1, value: 10000 - start - i }));
  const api = {
    battle: { getBattles: async () => ({ items: [{ _id: "b", rounds: ["r"], roundsHistory: [{ attackerDamages: 300000, defenderDamages: 300000 }], attacker: { damages: 300000 }, defender: { damages: 300000 } }] }) },
    battleRanking: { getRanking: async ({ cursor }) => ({ items: page(Number(cursor || 0)), nextCursor: String(Number(cursor || 0) + 100) }) }
  };
  const { samples: [sample] } = await loadBattleSpoils(api);
  assert.equal(sample.battle.items, 1);
  assert.equal(sample.rounds[0].items, 3);
  assert.equal(sample.rounds[0].ladder.at(-1).rank, 300);
});
