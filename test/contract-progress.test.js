import test from "node:test";
import assert from "node:assert/strict";
import { estimate, findRecord, readRecord, startOf } from "../api/_contract-progress.js";

const contract = (id, start, target, payout) => ({ id, start, target, payout });
const fighter = (id, money, parts, bounty = 0) => ({ id, money, bounty, parts });
const part = (first, last, damage) => ({ first, last, damage });

test("a paid contract is split the way the money was", () => {
  const result = estimate([contract("a", 100, 5e6, 250)], "a", [fighter("x", 230.95885, []), fighter("y", 19.04115, [], 4)], 254, true);
  assert.equal(result.state, "completed");
  assert.deepEqual(result.fighters.map(row => Math.round(row.damage)), [4619177, 380823]);
});

test("bounty money does not finish a contract, and damage from before it is only possible", () => {
  const result = estimate([contract("a", 100, 1000, 50)], "a", [fighter("x", 0, [part(110, 150, 300)], 500), fighter("y", 0, [part(20, 60, 900), part(80, 120, 5000)])], 500, true);
  assert.equal(result.state, "active");
  assert.equal(result.damage, 300);
  assert.equal(result.possible, 700);
  assert.equal(result.fighters.find(row => row.id === "y").possible, 700);
});

test("with two contracts of a unit, only the newest can still run", () => {
  const contracts = [contract("a", 100, 1000, 50), contract("b", 200, 1000, 50)], fighters = [fighter("x", 50, [part(110, 150, 1200), part(210, 230, 400)])];
  assert.equal(estimate(contracts, "a", fighters, 50, true).state, "completed");
  assert.equal(estimate(contracts, "a", fighters, 50, true).damage, 1000);
  const second = estimate(contracts, "b", fighters, 50, true);
  assert.deepEqual([second.state, second.damage], ["active", 400]);
  assert.equal(estimate(contracts, "b", fighters, 50, false).state, "expired");
});

test("the game's own record is used when it is the same contract", () => {
  const auction = { currentWinner: "m", forCountry: "c", minimumDamage: 5e6, updatedAt: "2026-12-30T10:52:04Z", expiresAt: "2026-12-30T10:51:43Z" };
  const record = { mu: "m", forCountry: "c", minimumDamage: 5e6, createdAt: "2026-12-30T10:52:04Z", status: "active", currentDamages: 4.84e6, damagesByUser: { x: 4.62e6, y: 214150 } };
  assert.equal(startOf(auction), Date.parse("2026-12-30T10:52:04Z"));
  assert.equal(findRecord([{ ...record, createdAt: "2026-12-30T08:00:00Z" }], auction), null);
  const progress = readRecord(findRecord([record], auction));
  assert.deepEqual([progress.exact, progress.state, progress.damage, progress.fighters.length], [true, "active", 4.84e6, 2]);
});
