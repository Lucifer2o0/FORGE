import test from "node:test";
import assert from "node:assert/strict";
import { summarizeSales } from "../api/gear-market.js";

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
