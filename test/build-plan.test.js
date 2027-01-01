import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Plain page scripts, run here for their calculation only. In one function, not a vm context: the search is far slower there.
const load = (edit = code => code) => new Function(edit(["../gear/engine.js", "../token.js", "../company.js", "../build-plan.js"].map(file => readFileSync(new URL(file, import.meta.url), "utf8")).join("\n"))
  + "\nreturn { GearEngine, bpPlan, bpMasteryPoints, bpMasteryCost, bpValue };")();
const page = load();

// [value at level 0, value per level], as in the game.
const VALUES = { attack: [100, 25], precision: [50, 5], criticalChance: [10, 5], criticalDamages: [100, 20], armor: [0, 6], dodge: [0, 4], health: [100, 10], hunger: [4, 1], lootChance: [5, 2], energy: [100, 10], production: [30, 3], companies: [2, 1], management: [1, 1] };
const levels = Array.from({ length: 11 }, (_, n) => n), costs = levels.map(n => n * (n + 1) / 2);
const profile = {
  level: 30, rankBonusPercent: 20, equipment: [],
  skills: Object.fromEntries(Object.entries(VALUES).map(([key, [base]]) => [key, { level: 0, value: base, total: base }])),
  skillConfig: Object.fromEntries(Object.entries(VALUES).map(([key, [base, step]]) => [key, { maxLevel: 10, totalCost: costs, value: levels.map(n => base + step * n), unlockAtLevel: levels.map(() => 1) }]))
};
const piece = (id, tier, price, stat) => ({ id, tier, price, ...stat });
const market = {
  food: { bread: 1.5, steak: 3.7 }, ammo: { light: 0.2 }, scraps: 0.24, case1: 3.8, case2: 27, spoils: null, tierValue: {},
  gear: {
    weapon: [piece("knife", "gray", 1.5, { attack: 30, crit: 3 }), piece("rifle", "blue", 13.5, { attack: 80, crit: 13 }), piece("jet", "red", 460, { attack: 270, crit: 46 })],
    ...Object.fromEntries([["helmet", 8, 40, 135], ["chest", 3, 13, 63], ["pants", 3, 13, 63], ["gloves", 3, 13, 45], ["boots", 3, 13, 53]]
      .map(([slot, ...stats]) => [slot, [piece(slot + 1, "gray", 1.5, { stat: stats[0] }), piece(slot + 3, "blue", 13.5, { stat: stats[1] }), piece(slot + 6, "red", 370, { stat: stats[2] })]]))
  }
};
const factory = (engineLevel, workers = []) => ({ itemCode: "iron", enginePoints: engineLevel * 24, managerCost: 0, paused: true, full: false, workers });
const factories = { products: { iron: { avg: 0.1 } }, factories: [factory(5), factory(4), factory(3)] };
const points = target => Object.values(target).reduce((sum, level) => sum + costs[level], 0);

test("war: the most damage the day can pay for; looter: more profit from less damage", async () => {
  const war = await page.bpPlan("war", profile, { market, factories }, 80, {}), looter = await page.bpPlan("looter", profile, { market, factories }, 80, {});
  assert.ok(points(war.levels) <= 80 && points(looter.levels) <= 80);
  assert.ok(war.fight.plan.profit + war.eco.plan.total > -1, "the day pays for the war: " + war.fight.plan.profit);
  assert.ok(war.fight.plan.profit < 0, "the factories pay for more damage");
  assert.ok(war.fight.plan.damage > looter.fight.plan.damage);
  assert.ok(looter.fight.plan.profit > war.fight.plan.profit && looter.fight.plan.profit > looter.fight.now.profit);
});

test("a locked skill keeps its level in every direction", async () => {
  for (const mode of ["war", "looter", "eco"]) {
    const { levels: plan } = await page.bpPlan(mode, profile, { market, factories }, 60, { dodge: { level: 5 }, energy: { level: 3 } });
    assert.equal(plan.dodge, 5, mode);assert.equal(plan.energy, 3, mode);assert.ok(points(plan) <= 60, mode);
  }
  await assert.rejects(page.bpPlan("eco", profile, { market, factories }, 10, { dodge: { level: 5 } }), /exceed/);
});

test("eco: runs the best factories you own, and no more places than that", async () => {
  const { levels: plan, eco } = await page.bpPlan("eco", profile, { factories }, 200, {});
  assert.equal(plan.companies, 1);assert.equal(plan.energy, 10);assert.equal(plan.production, 10);
  assert.equal(eco.now.engines.toFixed(2), "21.60");assert.equal(eco.plan.engines.toFixed(2), "28.80");
  assert.equal(eco.plan.work.toFixed(2), (200 * 2.4 / 10 * 60 * 0.1).toFixed(2));
});

test("eco: Management pays through your own workers", async () => {
  const worker = { stat: 40, bonus: 0, wage: 0.2, traits: [] };
  const { levels: plan, eco } = await page.bpPlan("eco", profile, { factories: { ...factories, factories: [factory(5, [worker, worker])] } }, 200, {});
  assert.equal(plan.management, 10);
  assert.equal(eco.now.workers.toFixed(2), (2 * (240 * 0.1 - 4.8)).toFixed(2));
  assert.equal(eco.plan.workers.toFixed(2), (2 * (240 * 1.2 * 0.1 - 4.8)).toFixed(2));
});


test("mastery: one point per level past 50, 1, 2, 4 then 8 points on one skill, on top of the bought levels", async () => {
  const at = (level, attack = 0) => ({ ...profile, level, skills: { ...profile.skills, attack: { ...profile.skills.attack, mastery: attack } } });
  assert.deepEqual([50, 57, 70, 90].map(level => page.bpMasteryPoints(at(level))), [0, 7, 20, 20]);
  assert.deepEqual([1, 2, 3, 4].map(page.bpMasteryCost), [1, 3, 7, 15]);
  assert.equal(page.bpValue(profile, "attack", 10, 2), 400);
  const used = mastery => Object.values(mastery).reduce((sum, levels) => sum + 2 ** levels - 1, 0);
  for (const mode of ["war", "looter", "eco"]) {
    const key = mode === "looter" ? "profit" : "damage", plan = level => page.bpPlan(mode, at(level), { market, factories }, 80, { dodge: { level: 2, mastery: level > 50 ? 1 : 0 } });
    const without = await plan(50), withPoints = await plan(57);
    assert.equal(used(without.mastery), 0, mode);
    assert.ok(used(withPoints.mastery) > 1 && used(withPoints.mastery) <= 7, mode);assert.equal(withPoints.mastery.dodge, 1, mode);
    assert.ok(points(withPoints.levels) <= 80, mode);
    if (mode === "eco") assert.ok(withPoints.eco.plan.total > without.eco.plan.total);
    else assert.ok(withPoints.fight.plan[key] > without.fight.plan[key], mode);
  }
});

test("a missed hit brings no case: cases follow Precision up to 100%, and Looter buys it", async () => {
  const engine = page.GearEngine, sel = [null, null, null, null, null, null, null, "bread"];
  const cases = precision => {
    const c = { p: { attack: 100, precision, criticalChance: 0, criticalDamage: 100, armor: 0, dodge: 0, health: 100, hunger: 4, lootChance: 10 }, rank: 0, country: 0, pillMult: 1, pillFirst: 1, hours: 24, bounty: 0, market };
    return engine.profitOf(engine.evalSel(...sel, c, true), c).cases;
  };
  assert.ok(Math.abs(cases(50) / cases(100) - 0.5) < 1e-9);assert.equal(cases(120), cases(100));
  assert.ok((await page.bpPlan("looter", profile, { market, factories }, 200, {})).levels.precision > 0);
});

test("Looter: the most profit of the whole day, so the factories get points too", async () => {
  const strict = load(code => code.replace("BP_SAME_PROFIT=.01", "BP_SAME_PROFIT=0"));
  const plan = context => context.bpPlan("looter", profile, { market, factories }, 120, {}), day = build => build.fight.plan.profit + build.eco.plan.total;
  const close = await plan(page), most = await plan(strict);
  assert.ok(close.levels.companies > 0);
  assert.ok(close.eco.plan.total >= most.eco.plan.total && day(close) > day(most) * 0.98, `${day(close)} a day, at most ${day(most)}`);
});

test("every fight skill locked: the gear is still chosen", async () => {
  const locked = Object.fromEntries(["attack", "precision", "criticalChance", "criticalDamages", "armor", "dodge", "health", "hunger", "lootChance"].map(key => [key, { level: 2 }]));
  const { fight } = await page.bpPlan("looter", profile, { market: { ...market, case1: 12 }, factories }, 80, locked);
  assert.ok(Object.values(fight.plan.sel).some(item => !item.id.endsWith("1") && item.id !== "knife"), JSON.stringify(fight.plan.sel));
});

test("/build counts a normal day: what 24 hours give back, without a full bar at the start", () => {
  const engine = page.GearEngine, sel = [null, null, null, null, null, null, null, "bread"];
  const p = { attack: 100, precision: 100, criticalChance: 0, criticalDamage: 100, armor: 0, dodge: 0, health: 100, hunger: 4, lootChance: 10 };
  const day = daily => engine.evalSel(...sel, engine.dayPlan({ p, rank: 0, country: 0, market, daily }), true);
  assert.ok(Math.abs(day(true).hits / day(false).hits - 2.4 / 3.4) < 1e-9);
  assert.ok(Math.abs(day(true).foodN - 4 * 2.4) < 1e-9);
});

test("War and Looter: as good as every split of a small budget with every gear", async () => {
  const pool = 9, rich = { market: { ...market, case1: 12 }, factories: { factories: [], products: {} } };   // cases dear enough for a small build to pay for itself
  const { fight } = await page.bpPlan("war", profile, rich, pool, {}), { fight: looter } = await page.bpPlan("looter", profile, rich, pool, {});
  const best = (() => {
    const E = page.GearEngine, player = E.normPlayer(profile), setup = E.skillSetup(player), c = E.dayPlan({ p: { ...player.s }, rank: .2, country: 0, bounty: 0, market, daily: true });
    const g = market.gear, best = { damage: 0, profit: -Infinity };
    (function walk(i, left) {
      if (i < setup.skills.length) { for (const o of setup.skills[i].opts) { if (o.cost > left) break; c.p[setup.skills[i].f.p] = o.value; walk(i + 1, left - o.cost); } return; }
      if (left > 1) return;
      for (const w of g.weapon) for (const h of g.helmet) for (const gl of g.gloves) for (const ch of g.chest) for (const pa of g.pants) if (pa.price >= ch.price) for (const bo of g.boots) for (const f of ["bread", "steak"]) {
        const r = E.evalSel(w, h, gl, ch, pa, bo, E.isKnife(w) ? null : "light", f, c, false), profit = r.landed * c.p.lootChance / 100 * (12 + market.case2 / 100) - r.cost;
        if (profit > best.profit) best.profit = profit;
        if (profit >= 0 && r.dmg > best.damage) best.damage = r.dmg;
      }
    })(0, pool);
    return best;
  })();
  assert.ok(best.damage > 0 && fight.plan.damage >= best.damage * 0.995, `${fight.plan.damage} of ${best.damage}`);
  assert.ok(looter.plan.profit >= best.profit - Math.abs(best.profit) * 0.0101, `${looter.plan.profit} of ${best.profit}`);
});

test("pill day and daily rewards: off by default, rewards buy War damage, a pill day is paid for", async () => {
  const pill = { ...market, pill: 30 }, run = (mode, options) => page.bpPlan(mode, profile, { market: pill, factories }, 80, {}, options);
  const day = build => build.fight.plan.profit + build.eco.plan.total + build.rewards;
  const plain = await run("war"), off = await run("war", { pill: false, rewards: false }), rewarded = await run("war", { rewards: true }), pilled = await run("war", { pill: true });
  assert.deepEqual(off.levels, plain.levels);assert.equal(off.fight.plan.damage, plain.fight.plan.damage);assert.equal(plain.rewards, 0);
  assert.ok(rewarded.rewards > 60 && rewarded.rewards < 80, String(rewarded.rewards));
  assert.ok(rewarded.fight.plan.damage > plain.fight.plan.damage && pilled.fight.plan.damage > plain.fight.plan.damage);
  assert.ok(day(rewarded) > -1 && day(pilled) > -1);
  assert.equal((await run("looter", { rewards: true })).rewards, 0);
  await assert.rejects(page.bpPlan("war", profile, { market, factories }, 80, {}, { pill: true }), /no price/);
});
