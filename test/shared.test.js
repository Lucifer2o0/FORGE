import test from "node:test";
import assert from "node:assert/strict";
import { cached, nextBatch } from "../api/_shared.js";

test("calls close together share one batch turn; a quiet instance goes at once", async () => {
  await nextBatch();
  const second = nextBatch(), third = nextBatch();
  assert.equal(second, third);
  await second;
  await new Promise(resolve => setTimeout(resolve, 300));
  const start = Date.now();
  await nextBatch();
  assert.ok(Date.now() - start < 100);
});

test("an entry in use stays in the cache when many new ones arrive", async () => {
  let loads = 0;
  const hot = () => cached("hot", 60000, () => ++loads);
  await hot();
  for (let i = 0; i < 1200; i++) { await cached("cold" + i, 60000, () => i); if (i % 100 === 0) await hot(); }
  await hot();
  assert.equal(loads, 1);
});
