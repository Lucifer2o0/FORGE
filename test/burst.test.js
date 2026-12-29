import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const page = vm.createContext({});
vm.runInContext(readFileSync(new URL("../gear/engine.js", import.meta.url), "utf8"), page);

test("9 of 10 simulated first bursts end inside the range shown", () => {
  const G = page.GearEngine;
  const market = { food: { cookedFish: 1 }, ammo: { light: 1 }, pill: 1, scraps: 0 };
  const player = { attack: 275, precision: 60, criticalChance: 35, criticalDamage: 180, armor: 24, dodge: 20, health: 160, hunger: 7 };
  const c = G.dayPlan({ pill: true, p: player, rank: 0.5, country: 0.77, market });
  const r = G.evalSel({ attack: 106, crit: 20, price: 1 }, { stat: 76, price: 1 }, { stat: 20, price: 1 }, { stat: 23, price: 1 }, { stat: 23, price: 1 }, { stat: 25, price: 1 }, "light", "cookedFish", c, true);
  let seed = 1, inside = 0;
  const random = () => (seed = seed * 48271 % 2147483647) / 2147483647;
  const runs = 4000, cost = 3.6, hit = r.mult * (275 + 106);   // 70 armor = 64%, precision 80%, crit 55% for +256%
  for (let i = 0; i < runs; i++) {
    let pool = 160 + 7 * 0.2 * 160, damage = 0;
    while (pool > 0) {
      if (random() >= r.effD) pool -= cost;
      damage += hit * (random() < 0.8 ? (random() < 0.55 ? 3.56 : 1) : 0.5);
    }
    if (Math.abs(damage / r.startDmg - 1) <= r.startSwing) inside++;
  }
  assert.ok(Math.abs(inside / runs - 0.9) < 0.025, `${inside / runs}`);
});
