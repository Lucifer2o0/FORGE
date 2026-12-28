import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// A plain page script, run here for its calculation only.
const page = vm.createContext({ setTimeout });
for (const file of ["../token.js", "../company.js"]) vm.runInContext(readFileSync(new URL(file, import.meta.url), "utf8"), page);

const products = { iron: { name: "Iron", raw: true, avg: 0.1, days: Array(7).fill(0.1) } };
let id = 0;
const worker = (traits = [], more = {}) => ({
  id: "w" + ++id, name: "Worker " + id, stat: 12, base: 12, bonus: 20, wage: 0.3, experience: { iron: 20 }, managerBonus: 0, moodLoss: 0,
  happiness: 50, male: true, country: "eg", traits: traits.map(t => typeof t === "string" ? { code: t, arg: null } : t), ...more
});
const factory = (name, engine, workers = [], more = {}) => ({
  id: name, name, itemCode: "iron", region: "r", enginePoints: engine * 24, storageLevel: 3, slots: 3, paused: false, full: false, managerCost: 0, workers, ...more
});
const plan = (factories, options) => page.coOptimize(factories, products, options);
const team = (w, ...coworkers) => ({ ...page.coTeam(w, factory("f", 1, [w, ...coworkers])) });

test("a stronger paused factory replaces the weakest running one", () => {
  const { steps } = plan([factory("a", 7), factory("b", 5), factory("c", 6, [], { paused: true })]);
  assert.equal(steps.length, 1);
  assert.deepEqual([steps[0].type, steps[0].on.name, steps[0].off.name], ["switch", "c", "b"]);
  assert.ok(Math.abs(steps[0].daily - 2.4) < 1e-9);
  assert.equal(plan([factory("a", 6), factory("b", 5, [], { paused: true })]).steps.length, 0);
  assert.equal(plan([factory("a", 5), factory("b", 6, [], { paused: true })], { switches: false }).steps.length, 0);
});

test("a switch takes the workers along, but not to another region", () => {
  const staff = () => [worker(), worker()];
  const [step] = plan([factory("a", 5, staff()), factory("b", 6, [], { paused: true })]).steps;
  assert.equal(step.carried.length, 2);
  assert.ok(Math.abs(step.daily - 2.4) < 1e-9);
  assert.equal(plan([factory("a", 5, staff()), factory("b", 6, [], { paused: true, region: "other" })]).steps.length, 0);
});

test("a worker leaves a paused factory for a free place", () => {
  const [step] = plan([factory("a", 7), factory("b", 1, [worker()], { paused: true })]).steps;
  assert.deepEqual([step.type, step.to.name], ["move", "a"]);
});

test("team traits follow the game's own rules", () => {
  const strong = worker([], { base: 15, wage: 0.5 }), foreign = worker([], { country: "fr" });
  assert.equal(team(worker(["rival"]), strong).stat, 3);
  assert.equal(team(worker(["rival"])).stat, -1);
  assert.equal(team(worker(["cosmopolitan"]), foreign, worker([], { country: "de" })).stat, 4);
  assert.deepEqual(team(worker(["xenophobe"]), foreign), { stat: -2, bonus: 0, happy: -5 });
  assert.equal(team(worker(["nationalist"]), foreign, worker()).happy, 10);
  assert.equal(team(worker(["nationalist"]), foreign).happy, 0);
  assert.deepEqual(team(worker(["primaDonna"], { wage: 0.9 }), strong), { stat: 0, bonus: 20, happy: 0 });
  assert.deepEqual(team(worker(["primaDonna"]), strong), { stat: 0, bonus: 0, happy: -10 });
  assert.deepEqual(team(worker(["primaDonna"])), { stat: 0, bonus: 0, happy: 0 });
  assert.equal(team(worker(["envious", "loyal"]), strong).happy, -2.5);
  assert.equal(team(worker(), worker(["mentor"], { base: 15 }), worker(["foreman"])).stat, 2);
  assert.equal(team(worker(), worker(["foreman"])).happy, 9);
  assert.equal(team(worker([{ code: "sweethearts", arg: strong.id }]), strong).bonus, 20);
  assert.equal(page.coToday(factory("f", 5, [worker(["talksToMachines"])]), products).engine.points, 240);
});

test("a rival moves next to a stronger worker, unless a nationality is missing", () => {
  const teams = more => [factory("a", 5, [worker(["rival"], { experience: { iron: 20 } }), worker()]), factory("b", 5, [worker([], { base: 16, stat: 16 }), worker(["xenophobe"], more)])];
  const { steps } = plan(teams());
  assert.ok(steps.some(s => [s.worker, s.other].some(w => w?.traits[0]?.code === "rival")));
  assert.equal(plan(teams({ country: null })).steps.length, 0);
});

test("happiness from a coworker stops counting at 100", () => {
  const happy = worker([], { happiness: 100 }), base = factory("a", 1, [happy]), own = page.coBaseline(base, happy, products);
  assert.ok(Math.abs(page.coWorkerPoints(own, factory("b", 1, [own, worker(["foreman"])]), 20, products) - 12 / 4 * 1.2 * 24) < 1e-9);
});

test("whoever stays keeps today's output, whatever traits the team has", () => {
  const codes = ["rival", "mentor", "foreman", "comic", "bully", "loner", "sociable", "primaDonna", "envious", "cosmopolitan", "xenophobe", "nationalist", "manHater", "claustrophobe", "loyal"];
  for (let i = 0; i < 200; i++) {
    const pick = n => (i * 7 + n * 5) % codes.length;
    const f = factory("a", 3, [0, 1, 2].slice(0, 1 + i % 3).map(n => worker([codes[pick(n)]], { base: 8 + n, stat: 9 + n, wage: 0.2 + n / 10, male: n % 2 === 0, country: ["eg", "fr"][n % 2], happiness: 40 + n * 5 })));
    const today = page.coToday(f, products), own = f.workers.map(w => page.coBaseline(f, w, products));
    own.forEach((w, n) => assert.ok(Math.abs(page.coWorkerPoints(w, { ...f, workers: own }, 20, products) - today.workers[n].points) < 1e-9));
  }
});

const settled = (factories, options) => plan(factories, { switches: false, moves: false, changes: false, ...options }).state;

test("a manager is kept, moved to the stronger team, or let go", () => {
  const strong = () => [worker([], { stat: 20, base: 20 }), worker([], { stat: 20, base: 20 })];
  const managed = (cost, workers) => factory("a", 5, workers.map(w => ({ ...w, managerBonus: 10 })), { managerCost: cost });
  // Two workers at 20 Production make 240 points a day before bonuses, so 10% is 24 points: 2.4 a day.
  const [keep] = page.coManagerPlan(settled([managed(0.05, strong())]), products).rows;
  assert.equal(keep.type, "keep");
  assert.ok(Math.abs(keep.gain - 1.2) < 1e-9);
  assert.equal(page.coManagerPlan(settled([managed(0.2, strong())]), products).rows[0].type, "fire");
  const { rows: [move] } = page.coManagerPlan(settled([managed(0.05, [worker()]), factory("b", 5, strong())]), products);
  assert.deepEqual([move.type, move.to.name], ["move", "b"]);
  const { free } = page.coManagerPlan(settled([factory("a", 5), factory("b", 5, strong())]), products);
  assert.equal(free.factory.name, "b");
  assert.ok(Math.abs(free.pay - 0.02) < 1e-9);
});

test("the next tool goes to the worker who gains most, never to an improviser", () => {
  const workers = [worker([], { stat: 20 }), worker(["handy"]), worker(["improviser"], { stat: 30 }), worker([], { stat: 40, tool: { left: 0.5 }, toolBonus: 10 })];
  const rows = page.coToolPlan(settled([factory("a", 1, workers)]), products);
  assert.deepEqual([...rows.map(r => r.worker.id)], [workers[1].id, workers[0].id]);
  assert.ok(Math.abs(rows[1].gain - 20 / 4 * 0.12 * 24 * 0.1) < 1e-9);
});

test("training goes to who gains most, on the stat that pays", () => {
  const paid = worker([], { trainingsLeft: 3, stat: 20, base: 20, wage: 0.6, retireInDays: 30 }), cheap = worker([], { trainingsLeft: 3, stat: 4, base: 4, wage: 0.01, retireInDays: 30 }), done = worker([], { trainingsLeft: 0 });
  const state = settled([factory("a", 1, [paid, cheap, done])]), rows = page.coTrainingPlan(state, products, 0);
  assert.deepEqual(Object.fromEntries(rows.map(r => [r.worker.id, r.stat])), { [paid.id]: "Responsibility", [cheap.id]: "Production" });
  assert.equal(rows[0].worker.id, cheap.id);
  assert.equal(page.coTrainingPlan(state, products, 1000).length, 0);
  const { cards } = page.coTrainingCards(state[0], state[0].workers[1], products);
  assert.equal(cards.find(c => c.rarity === "Common").names[0], "Cram");
});

test("only a worker weaker than an average new one is replaced", () => {
  const replaced = more => page.coReplacements(settled([factory("a", 1, [worker([], { trainingsLeft: 0, responsibility: 0, ...more })])]), products, 0);
  assert.equal(replaced({ stat: 2, base: 12, wage: 0.3 }).length, 1);
  assert.equal(replaced({ stat: 25, base: 25, wage: 0.4 }).length, 0);
  assert.equal(replaced({ stat: 2, base: 12, wage: 0.3, retireInDays: 5 }).length, 0);
  assert.equal(replaced({ stat: 2, base: 12, wage: 0.3, traits: [{ code: "trainer", arg: null }] }).length, 0);
});
