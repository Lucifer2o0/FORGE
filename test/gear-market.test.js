import test from "node:test";
import assert from "node:assert/strict";
import { priceByStats, readSales, summarizeSales as summarize } from "../api/gear-market.js";

const summarizeSales = (transactions, count) => summarize(readSales(transactions), count);
const sale = (minutesAgo, money, extra = {}) => ({ createdAt: new Date(Date.now() - minutesAgo * 60000).toISOString(), money, ...extra });

test("price is the median of the newest sales asked for, whatever order they arrive in", () => {
  const sales = Array.from({ length: 50 }, (_, i) => sale(i, i + 1)).reverse(); // the newest costs 1
  assert.equal(summarizeSales(sales).price, 15.5);
  assert.equal(summarizeSales(sales, 10).price, 5.5);
});

test("one odd sale does not move the price", () => {
  assert.equal(summarizeSales([sale(1, 900), sale(2, 50), sale(3, 51)]).price, 51);
});

test("ignores sales without a price or older than 30 days, and averages the stats", () => {
  const day = 24 * 60;
  const result = summarizeSales([
    sale(1, 20, { quantity: 2, item: { skills: { attack: 100 } } }),
    sale(2, 10, { item: { skills: { attack: 120 } } }),
    sale(3, undefined), sale(31 * day, 500)
  ]);
  assert.deepEqual(result, { price: 10, stats: { attack: 110 } });
  assert.equal(summarizeSales([]).price, null);
});

test("each stat roll gets its own median; missing rolls are estimated between their neighbours", () => {
  const sales = readSales([71, 72, 74, 75].flatMap((stat, i) => Array.from({ length: 5 }, (_, n) =>
    sale(n, 50 + i * 5 + n * 0.01, { item: { skills: { criticalDamages: stat } } }))));
  const rolls = priceByStats({ criticalDamages: [71, 75] }, sales, 30);
  assert.deepEqual(rolls.map(roll => [roll[0], roll[2]]), [[71, 5], [72, 5], [73, 0], [74, 5], [75, 5]]);
  assert.equal(rolls[0][1], 50.02);
  assert.ok(rolls[2][1] > rolls[1][1] && rolls[2][1] < rolls[3][1]);
});

test("weapons are priced by both stats, and one odd sale does not bend the estimates", () => {
  const price = (attack, crit) => 45 * Math.exp((attack - 101) / 100 + (crit - 16) / 20);
  const sales = readSales(Array.from({ length: 60 }, (_, i) => {
    const attack = 101 + (i * 7) % 30, crit = 16 + (i * 3) % 5;
    return sale(i, i === 30 ? 900 : price(attack, crit), { item: { skills: { attack, criticalChance: crit } } });
  }));
  const rolls = priceByStats({ attack: [101, 130], criticalChance: [16, 20] }, sales, 30);
  assert.equal(rolls.length, 150);
  for (const [attack, crit, value] of rolls) assert.ok(Math.abs(value / price(attack, crit) - 1) < 0.05);
});

test("an item with too few sales gets no estimated rolls", () => {
  assert.deepEqual(priceByStats({ dodge: [51, 60] }, readSales([sale(1, 470, { item: { skills: { dodge: 55 } } })]), 10), []);
});
