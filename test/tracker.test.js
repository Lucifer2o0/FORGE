import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// tracker.js is a plain page script, so it is run here for its calculation only.
const page = vm.createContext({});
for (const file of ["../token.js", "../company.js", "../tracker.js"]) vm.runInContext(readFileSync(new URL(file, import.meta.url), "utf8"), page);

const market = {
  items: [
    { code: "rifle", rarity: "Rare", stats: { attack: 80, criticalChance: 12 }, price: 13, rolls: [[90, 15, 20, 5]] },
    { code: "helmet4", rarity: "Epic", stats: { criticalDamages: 80 }, price: 60, rolls: [] }
  ],
  products: { case1: 4, case2: 30, cocain: 34, lightAmmo: 0.2, steak: 4, scraps: 0.25 }
};
const rifle = { code: "rifle", stats: { attack: 90, criticalChance: 15 } }, helmet = { code: "helmet4", stats: { criticalDamages: 75 } };
const battle = { total: 1000, hits: 200, gold: 50, case1: 10, case2: 1, items: [helmet] };
const pill = { from: "2026-12-27T00:00:00Z", to: "2026-12-27T08:00:00Z" };
const data = {
  windows: { pill }, health: { max: 100 }, hunger: { max: 10 },
  gear: { weapon: rifle, other: [helmet], ammo: "lightAmmo", armorPercent: 50, dodgePercent: 50 }
};

test("price: the item's own stat roll, then its usual price", () => {
  assert.equal(page.trPrice(rifle, market), 20);
  assert.equal(page.trPrice(helmet, market), 60);
  assert.equal(page.trPrice({ code: "jet", stats: {} }, market), null);
});

test("profit is what the hits earned minus what they used", () => {
  const result = page.trResult(data, { ...pill, battles: [{ battle, damage: 1000 }] }, market, "steak");
  assert.equal(result.income, 50 + 10 * 4 + 30 + 60);
  // 200 hits: ammo 40; weapon 2 x (20 - 18 scraps); helmet 1 x (60 - 54 scraps).
  // Health lost 500, 180 of it from full health and regeneration, the rest from 21.3 steaks, but only 18 fit.
  assert.ok(Math.abs(result.cost - (34 + 40 + 2 * 15.5 + 46.5 + 18 * 4)) < 1e-6);
  assert.equal(result.missing.length, 0);
  const half = page.trResult(data, { ...pill, battles: [{ battle, damage: 500 }] }, market, "none");
  assert.equal(half.income, 90);
  assert.ok(Math.abs(half.cost - (34 + 20 + 15.5 + 23.25)) < 1e-6);
});

test("something without a price is named, not counted as free", () => {
  const result = page.trResult(data, { ...pill, battles: [{ battle, damage: 1000 }] }, { ...market, products: { ...market.products, cocain: undefined } }, "none");
  assert.deepEqual([...result.missing], ["Pill"]);
});

test("factories add their share of a day, or cost it when wages are higher", () => {
  const factory = { itemCode: "lead", enginePoints: 240, managerCost: 0, workers: [] };
  const company = { products: { lead: { avg: 0.1 } }, factories: [factory, { ...factory, paused: true }] };
  const window = { ...pill, battles: [{ battle, damage: 1000 }] }, alone = page.trResult(data, window, market, "none");
  const result = page.trResult(data, window, market, "none", company);
  assert.ok(Math.abs(result.factories - 8) < 1e-9);   // 240 points x 0.1 in a day, 8 of 24 hours
  assert.ok(Math.abs(result.net - alone.net - 8) < 1e-9);
  assert.equal(result.fight, alone.net);
  const losing = page.trResult(data, window, market, "none", { ...company, factories: [{ ...factory, managerCost: 2 }] });
  assert.ok(Math.abs(losing.factories + 8) < 1e-9);
  assert.equal(losing.income, alone.income);
  assert.ok(Math.abs(losing.cost - alone.cost - 8) < 1e-9);
});

test("today's real total is the change in wealth, and the rest is everything else", () => {
  const day = { from: "2026-12-27T04:00:00Z", to: pill.to, battles: [{ battle, damage: 1000 }] }, before = page.trResult(data, day, market, "none");
  assert.ok(!before.spent.some(([name]) => name === "Pill"));   // taken before this window
  assert.equal(before.other, null);
  for (const wealth of [500, 0, -500]) {
    const result = page.trResult(data, { ...day, wealth }, market, "none");
    assert.ok(Math.abs(result.net - wealth) < 1e-9);
    assert.ok(Math.abs(result.fight + result.other - wealth) < 1e-9);
    assert.ok([...result.earned, ...result.spent].every(([, value]) => value >= 0));
  }
});
