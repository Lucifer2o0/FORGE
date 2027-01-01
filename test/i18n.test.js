import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const page = vm.createContext({});
for (const file of ["../i18n-ar.js", "../admin-ar.js", "../i18n.js"]) vm.runInContext(readFileSync(new URL(file, import.meta.url), "utf8"), page);
const arabic = page.makeTranslator(page.FORGE_AR);

test("a text is found whatever its case and spaces", () => {
  assert.equal(arabic("Load player ↗"), "تحميل اللاعب ↖");
  assert.equal(arabic(" per  day "), " في اليوم ");
  assert.equal(arabic("Some new text"), null);
});

test("the changing parts are kept, and translated when they are known", () => {
  assert.equal(arabic("LEVEL 51 · MILITARY RANK 98"), "المستوى 51 · الرتبة العسكرية 98");
  assert.equal(arabic("Debuff 2h 04m"), "أثر سلبي 2\u00a0س\u00a004\u00a0د");
  assert.equal(arabic("Swap Ali and Mona"), "بدّل بين Ali و Mona");
  assert.equal(arabic("With these skills the planner also changes: Food: Steak. Uses the 90 points your fight skills hold now; energy, production, companies and management are not touched. WarEra charges for a reset and allows one every 7 days.").split(" يستخدم")[0],
    "مع هذه المهارات يغير المخطط أيضًا: الطعام: ستيك.");
});

test("a number is not a letter: words that end like a unit stay as they are", () => {
  assert.equal(arabic("Golden fish"), null);
  assert.equal(arabic("8h"), "8 ساعة");
  assert.equal(arabic("3.57M"), null);
  for (const damage of ["1M", "2M", "10M", "2B"]) assert.equal(arabic(damage), null);
  assert.equal(arabic("1m"), "1 د");
  assert.equal(arabic("Fighting +146, factories −33"), "القتال \u2066+146\u2069، المصانع \u2066−33\u2069");
});

test("every Arabic text has as many changing parts as its English text", () => {
  for (const [english, text] of Object.entries(page.FORGE_AR)) assert.equal((text.match(/\{\}/g) || []).length, (english.match(/\{#?\}/g) || []).length, english);
});
