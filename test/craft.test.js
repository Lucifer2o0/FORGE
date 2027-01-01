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
  assert.equal(random.average, (chosen.average + other.average) / 2);
  assert.equal(random.chance, 0.125);   // only the 35 sale of the rifle beats 21.5
});

test("one stat roll has its own price", () => {
  assert.deepEqual({ ...page.crRoll(rifle, [72, 11]) }, { price: 20, sales: 0 });
  assert.equal(page.crRoll(rifle, [90, 15]), null);
});

test("without scraps or steel prices there is no answer", () => {
  assert.equal(page.crPlan({ products: { scraps: 0.25 }, items: [rifle] }), null);
});
