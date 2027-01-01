import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// craft.js is a plain page script, so it is run here for its calculation only.
const page = vm.createContext({});
vm.runInContext(readFileSync(new URL("../craft.js", import.meta.url), "utf8"), page);
const plan = market => JSON.parse(JSON.stringify(page.crPlan(market)));

const products = { scraps: 0.25, steel: 2 };
const rifle = { code: "rifle", name: "Rifle", slot: "weapon", rarity: "Rare", stats: { attack: 80, criticalChance: 13 }, price: 17, rolls: [[71, 11, 10, 4], [71, 12, 17, 3], [72, 11, 20, 0], [72, 12, 35, 5]] };
const helmet = { code: "helmet3", name: "Rare helmet", slot: "helmet", rarity: "Rare", stats: { criticalDamages: 50 }, price: 13, rolls: [] };

test("choosing the piece doubles the steel, a random craft does not", () => {
  const [chosen, , random] = plan({ products, items: [rifle, helmet] });
  assert.deepEqual([chosen.cost, chosen.steel, chosen.steelCost], [54 * 0.25 + 8 * 2, 8, 16]);
  assert.deepEqual([random.key, random.cost, random.steel], ["random-Rare", 54 * 0.25 + 4 * 2, 4]);
});

test("a bad result is worth its scraps, so no craft loses more than its steel", () => {
  const [chosen, other, random] = plan({ products, items: [rifle, helmet] });
  assert.equal(chosen.average, (13.5 + 17 + 20 + 35) / 4);
  assert.equal(chosen.chance, 0.25);
  assert.equal(other.net, -other.steelCost);
  assert.ok(Math.abs(random.average - (30 * chosen.average + 14 * other.average) / 44) < 1e-9);   // a weapon comes out more often
  assert.ok(Math.abs(random.chance - 0.25 * 30 / 44) < 1e-9);   // only the 35 sale of the rifle beats 21.5
});

test("one stat roll has its own price", () => {
  assert.deepEqual({ ...page.crRoll(rifle, [72, 11]) }, { price: 20, sales: 0 });
  assert.equal(page.crRoll(rifle, [90, 15]), null);
});

test("without scraps or steel prices there is no answer", () => {
  assert.equal(page.crPlan({ products: { scraps: 0.25 }, items: [rifle] }), null);
});

test("scraps are crafted only when that beats selling them", () => {
  const use = (market, owned) => JSON.parse(JSON.stringify(page.crUse(page.crPlan(market), owned)));
  const poor = use({ products, items: [rifle, helmet] }, 120);
  assert.equal(poor.sell, 30);
  assert.ok(poor.best.total < poor.sell);
  const rich = use({ products, items: [{ ...rifle, rolls: [[71, 11, 40, 4]] }] }, 120);
  assert.deepEqual([rich.best.entry.key, rich.best.crafts, rich.best.left, rich.best.steel], ["random-Rare", 2, 12, 8]);
  assert.equal(rich.best.total, 2 * (40 - 8) + 12 * 0.25);   // two sales, less the steel, plus the scraps left
  assert.equal(use({ products, items: [rifle] }, 5).best, null);
});

test("a case is worth the average of what comes out, and never less than the scraps", () => {
  const worth = JSON.parse(JSON.stringify(page.crCase({ products: { scraps: 0.25, case1: 4 }, items: [rifle, helmet] }, "case1")));
  const rare = (30 * (13.5 + 17 + 20 + 35) / 4 + 14 * 13.5) / 44;
  const average = 0.62 * 1.5 + 0.3 * 4.5 + 0.071 * rare + 0.0085 * 40.5 + 0.0004 * 121.5 + 0.0001 * 364.5;
  assert.ok(Math.abs(worth.average - average) < 1e-9);
  assert.equal(page.crCase({ products: { scraps: 0.25 }, items: [] }, "case1"), null);
  assert.ok(Math.abs(page.crCase({ products: { scraps: 0.25, case2: 4 }, items: [] }, "case2").results.reduce((sum, [, chance]) => sum + chance, 0) - 1) < 1e-9);
});

test("the chance that opening pays more follows the number of cases", () => {
  const coin = { price: 1, results: [[0, 0.75], [4.0001, 0.25]] };   // a win pays for four cases
  assert.ok(Math.abs(page.crCaseChance(coin, 1) - 0.25) < 1e-6);
  assert.ok(Math.abs(page.crCaseChance(coin, 3) - (1 - 0.75 ** 3)) < 1e-6);
  const bad = { price: 2, results: [[1, 0.9], [3, 0.1]] };
  assert.ok(page.crCaseChance(bad, 1000) < 1e-6);
});
