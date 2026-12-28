import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const page = vm.createContext({});
for (const file of ["../i18n-ar.js", "../search.js"]) vm.runInContext(readFileSync(new URL(file, import.meta.url), "utf8"), page);
const countries = [["Australia", "au"], ["Russia", "ru"], ["South Korea", "kr"], ["United States", "us"], ["United Kingdom", "gb"], ["Saudi Arabia", "sa"], ["São Tomé and Príncipe", "st"], ["Egypt", "eg"], ["Algeria", "dz"], ["Niger", "ne"], ["Nigeria", "ng"]];
const search = query => [...page.findByName(countries, query, ([name, code]) => [name, page.FORGE_AR[name], code])].map(([name]) => name);

test("the closest name comes first: whole name or short form, then the start of a word, then the rest", () => {
  assert.deepEqual(search("us"), ["United States", "Australia", "Russia"]);
  assert.deepEqual(search("uk"), ["United Kingdom"]);
  assert.equal(search("eg")[0], "Egypt");
  assert.equal(search("niger")[0], "Niger");
  assert.deepEqual(search("kor"), ["South Korea"]);
  assert.deepEqual(search("zzz"), []);
  assert.deepEqual(search(" "), []);
});

test("accents and the spellings of Arabic letters do not matter", () => {
  assert.deepEqual(search("sao tome"), ["São Tomé and Príncipe"]);
  assert.deepEqual(search("مصر"), ["Egypt"]);
  assert.deepEqual(search("السعوديه"), ["Saudi Arabia"]);
  assert.equal(search("استراليا")[0], "Australia");
});
