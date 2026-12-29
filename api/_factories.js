import { createAPIClient } from "@wareraprojects/api";
import { cached, getAllCountries, getGameConfig, mapLimit, HOUR, MINUTE } from "./_shared.js";

// Data for the Company Optimizer: one player's factories, their workers (only
// with the player's own API token) and what each product earned this week.

const DAYS = 7;
const NAMES = { cocain: "Pill" };
const num = value => typeof value === "number" && Number.isFinite(value) ? value : null;
const idOf = value => typeof value === "string" ? value : value?._id ?? null;
const nameOf = code => NAMES[code] ?? code.replace(/([A-Z])/g, " $1").toLowerCase().replace(/^./, c => c.toUpperCase());

// Money per production point of every product, after buying its ingredients:
// now, and on each of the last 7 finished days. The game sometimes skips a day in
// its history: that day keeps the price of the day before, for up to 2 days in a
// row. A product still without a price, or with such an ingredient, is left out.
export function buildProducts(items, prices, tradingByCode, today) {
  const dayKeys = Array.from({ length: DAYS }, (_, i) => new Date(today - (DAYS - i) * 24 * HOUR).toISOString().slice(0, 10));
  const daily = Object.fromEntries(Object.entries(tradingByCode).map(([code, rows]) => {
    const byDay = new Map((rows ?? []).map(row => [String(row?.valueAt ?? "").slice(0, 10), num(row?.avgValue)]));
    const before = (day, days) => new Date(Date.parse(day) - days * 24 * HOUR).toISOString().slice(0, 10);
    return [code, dayKeys.map(day => byDay.get(day) ?? byDay.get(before(day, 1)) ?? byDay.get(before(day, 2)) ?? null)];
  }));
  const products = {};
  for (const [code, item] of Object.entries(items)) {
    const points = num(item?.productionPoints);
    if (!points || points <= 0) continue;
    const needs = Object.entries(item.productionNeeds ?? {});
    const perPoint = priceOf => {
      const parts = [priceOf(code), ...needs.map(([need]) => priceOf(need))];
      if (parts.some(price => !(price > 0))) return null;
      return (parts[0] - needs.reduce((sum, [, amount], i) => sum + amount * parts[i + 1], 0)) / points;
    };
    const days = dayKeys.map((_, i) => perPoint(need => daily[need]?.[i]));
    const now = perPoint(need => num(prices[need]));
    if (now === null || days.includes(null)) continue;
    products[code] = { name: nameOf(code), raw: item.type === "raw", now, days, avg: days.reduce((a, b) => a + b) / DAYS };
  }
  return products;
}

async function loadProducts(api, config) {
  const items = config?.items ?? {};
  const codes = Object.keys(items).filter(code => items[code]?.productionPoints > 0);
  const [prices, trading] = await Promise.all([
    cached("factoryPrices", MINUTE, () => api.itemTrading.getPrices({})),
    // Only a complete answer is kept, so one failed product is asked for again.
    cached("factoryTrading", HOUR, async () => {
      const rows = await mapLimit(codes, 5, code => api.itemTrading.getItemTrading({ itemCode: code }));
      if (rows.some(row => !row)) throw new Error("Price history is incomplete.");
      return Object.fromEntries(codes.map((code, i) => [code, rows[i].values]));
    })
  ]);
  return { products: buildProducts(items, prices ?? {}, trading, Date.now()), concrete: num(prices?.concrete), steel: num(prices?.steel) };
}

// One employee, reduced to what the page shows and calculates with.
export function readWorker(employee, itemCode, countryCodes = {}) {
  const stat = num(employee?.breakdown?.production?.total) ?? num(employee?.base?.production) ?? 0;
  const contributions = employee?.productionBonus?.contributions ?? [];
  const share = pattern => contributions.filter(c => pattern.test(String(c?.source))).reduce((sum, c) => sum + (num(c?.percent) ?? 0), 0);
  // The game's own hourly output wins over the sum of bonuses it lists.
  const output = num(employee?.estimate?.production);
  const bonus = output > 0 && stat > 0 ? (output / (stat / 4) - 1) * 100 : num(employee?.productionBonus?.total) ?? 0;
  const experience = {};
  for (const [code, value] of Object.entries(employee?.specializations ?? {})) if (num(value) !== null) experience[code] = Math.min(20, Math.max(0, value));
  const current = share(/speciali[sz]/i);
  if (current > 0) experience[itemCode] = Math.min(20, current);
  return {
    id: employee._id, name: String(employee.name ?? "Worker").slice(0, 60), stat, bonus,
    // Without coworkers' effects: decides who is the stronger one in a team.
    base: num(employee?.base?.production) ?? stat,
    wage: num(employee?.estimate?.wage) || num(employee?.wage) || 0,
    traits: (employee.traits ?? []).filter(t => typeof t?.code === "string").map(t => ({ code: t.code, arg: t.arg ?? null })),
    experience, managerBonus: share(/manager/i),
    // Bonuses that any worker in this place would get, and the one of the tool.
    placeBonus: share(/management|region|strategic/i), toolBonus: share(/^tool$/i),
    responsibility: num(employee.base?.responsibility) ?? 0, wageExpectation: num(employee.wageExpectation),
    // Trainings start over at 00:00 UTC.
    trainedToday: employee.trainingsToday >= employee.trainingsPerDay && String(employee.lastTrainedAt ?? "").slice(0, 10) === new Date().toISOString().slice(0, 10),
    // Output lost to low happiness right now, as a negative percent.
    moodLoss: Math.min(0, share(/happi/i)), male: employee.gender === "male",
    country: countryCodes[idOf(employee.nationality)] ?? null,
    age: num(employee.age), retireInDays: num(employee.retireInDays),
    happiness: num(employee.happinessBreakdown?.value), mayQuit: employee.happinessBreakdown?.quitChance > 0,
    luck: num(employee.breakdown?.luck?.total) ?? num(employee.base?.luck),
    trainingsLeft: Math.max(0, (num(employee.potentialMax) ?? 0) - (num(employee.potential) ?? 0)),
    tool: employee.toolItem?.code ? {
      code: String(employee.toolItem.code), bonus: num(employee.toolStatus?.bonusPercent),
      left: employee.toolItem.maxState > 0 ? Math.min(1, Math.max(0, (num(employee.toolItem.state) ?? 0) / employee.toolItem.maxState)) : null
    } : null
  };
}

// "Check" button: does the game accept this token, and whose is it? The owner is
// only known through the token's workers, so it stays null for a player with none.
export async function checkToken(api, token) {
  if (!token) return { state: "rejected", owner: null };
  try {
    const reply = await createAPIClient({ apiKey: token, timeoutMs: 15000 }).employee.getMyEmployees();
    const ownerId = idOf((Array.isArray(reply) ? reply : reply?.items ?? [])[0]?.owner);
    const user = ownerId ? await api.user.getUserLite({ userId: ownerId }).catch(() => null) : null;
    return { state: "ok", owner: user ? { id: ownerId, username: user.username } : null };
  } catch (error) {
    return { state: Number(error?.data?.httpStatus ?? error?.cause?.status) === 401 ? "rejected" : "unavailable", owner: null };
  }
}

// Levels of one factory upgrade: the steel each one costs and what it gives.
function upgradeSteps(upgrade, stat) {
  return Object.values(upgrade?.levels ?? {})
    .map(l => ({ level: num(l?.level), steel: num(l?.steelCost), value: num(l?.stats?.[stat]) }))
    .filter(l => l.level !== null && l.steel !== null && l.value !== null)
    .sort((a, b) => a.level - b.level);
}

// How many factories the player may run at each Companies level, and the skill points it takes.
// Factory number n costs n times `buildCost` concrete (seen on the factories of several players).
function factoryLimit(user, config) {
  const skill = user.skills?.companies, level = num(skill?.level) ?? 0;
  const levels = Object.entries(config?.skills?.companies?.levels ?? {})
    .map(([key, l]) => ({ level: Number(key), value: num(l?.value), total: num(l?.totalCost) }))
    .filter(l => l.value !== null && l.total !== null).sort((a, b) => a.level - b.level);
  const now = levels.find(l => l.level === level);
  return {
    level, levels, spent: now?.total ?? 0,
    // Places that do not come from skill points, such as mastery.
    extra: Math.max(0, (num(skill?.total) ?? now?.value ?? 0) - (now?.value ?? 0)),
    freePoints: num(user.leveling?.availableSkillPoints) ?? 0,
    buildCost: num(config?.company?.constructionCostIncreasePerCompany)
  };
}

export async function loadFactories(api, userId, token) {
  const own = token ? createAPIClient({ apiKey: token, timeoutMs: 15000 }) : null;
  const [user, list, config] = await Promise.all([
    api.user.getUserById({ userId }), api.company.getCompanies({ userId, perPage: 100 }), getGameConfig(api)
  ]);
  if (!user) return null;
  const ids = (Array.isArray(list) ? list : list?.items ?? []).map(idOf).filter(id => /^[a-f0-9]{24}$/i.test(id ?? "")).slice(0, 30);
  let workers = token ? "ok" : null;
  const [companies, managers, staff, market, countries] = await Promise.all([
    // All at once: they travel as one batch, which WarEra counts as one request.
    mapLimit(ids, 30, companyId => api.company.getById({ companyId })),
    mapLimit(ids, 30, companyId => api.manager.getByCompanyId({ companyId })),
    own ? own.employee.getMyEmployees().catch(error => {
      workers = Number(error?.data?.httpStatus ?? error?.cause?.status) === 401 ? "rejected" : "unavailable";
      return null;
    }) : null,
    loadProducts(api, config),
    // Only for the workers' flags, so a failure here does not stop the page.
    own ? getAllCountries(api).catch(() => []) : []
  ]);
  if (companies.some(company => !company)) throw new Error("A factory could not be read.");
  const everyone = Array.isArray(staff) ? staff : staff?.items ?? [];
  const mine = everyone.filter(employee => idOf(employee?.owner) === userId);
  if (everyone.length && !mine.length) workers = "other-player";

  const countryCodes = Object.fromEntries(countries.map(country => [country._id, country.code ?? null]));
  const upgrades = config?.upgradesConfig ?? {};
  const factories = companies.map((company, index) => {
    const engineLevel = Number(company.activeUpgradeLevels?.automatedEngine) || 0;
    const manager = managers[index];
    return {
      id: company._id, name: String(company.name ?? "").slice(0, 60), itemCode: company.itemCode ?? null, region: idOf(company.region),
      engineLevel, storageLevel: Number(company.activeUpgradeLevels?.storage) || 1, breakRoomLevel: Number(company.activeUpgradeLevels?.breakRoom) || 1,
      enginePoints: num(upgrades.automatedEngine?.levels?.[engineLevel]?.stats?.dailyProd) ?? 0,
      slots: num(upgrades.breakRoom?.levels?.[company.activeUpgradeLevels?.breakRoom]?.stats?.maxWorkers) ?? 1,
      paused: Boolean(company.disabledAt), full: company.isFull === true,
      managerCost: num(manager?.hourlyWage) ?? 0, managerPercent: manager?.isInactive ? 0 : num(manager?.productionBonusPercent) ?? 0,
      workers: workers === "ok" ? mine.filter(e => idOf(e.company) === company._id).map(e => readWorker(e, company.itemCode, countryCodes)) : []
    };
  });
  return {
    player: { id: user._id, username: user.username, avatarUrl: user.avatarUrl ?? null, level: num(user.leveling?.level), militaryRank: num(user.militaryRank), production: num(user.skills?.production?.total) ?? num(user.skills?.production?.value), rankBonusPercent: num(user.skills?.attack?.militaryRankPercent) },
    workers, factories, products: market.products,
    upgradeLevels: {
      engine: upgradeSteps(upgrades.automatedEngine, "dailyProd"),
      storage: upgradeSteps(upgrades.storage, "maxProduction"),
      breakRoom: upgradeSteps(upgrades.breakRoom, "maxWorkers")
    },
    limit: factoryLimit(user, config), money: num(user.stats?.wealth?.money),
    steelPrice: market.steel, concretePrice: market.concrete,
    changeCost: (num(config?.company?.changeItemCost) ?? 0) * (market.concrete ?? 0)
  };
}
