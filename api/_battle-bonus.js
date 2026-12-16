import { cached, getGameConfig, MINUTE } from "./_shared.js";

// The battle bonus a player gets on each side of one battle, and what the player
// already earned there (cases, war spoils, bounty, contract money).
//
// WarEra computes the real bonus only for the signed-in player
// (battle.getDamageBonuses needs a login), so this rebuilds it from public data
// with the percentages in gameConfig.battle and gameConfig.upgradesConfig:
//   patriot (your country fights this side), alliance (your country is an ally
//   of this side), country order, MU order, MU headquarters, region bunker
//   (defender) / military base (attacker) — full for patriots, half for allies —
//   and the malus when this side's region is not linked to its capital.
// Sworn enemy, defensive pact, mercenary contract, resistance and government
// effects are not public, so the planner leaves them to the player.
//
// Served by /api/war-overview?view=bonus&battle=<id>&user=<id> (Vercel caps the
// number of API routes, so this does not get its own route).

const ID = /^[a-f0-9]{24}$/i;

function idOf(value) {
  if (typeof value === "string") return value;
  if (value && typeof value._id === "string") return value._id;
  return null;
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function upgradeBonus(config, type, level, stat) {
  const levels = config?.upgradesConfig?.[type]?.levels ?? {};
  return num(levels[String(level)]?.stats?.[stat]);
}

const getCountry = (api, countryId) => cached("country:" + countryId, 10 * MINUTE, () => api.country.getCountryById({ countryId }));
const getRegion = (api, regionId) => cached("region:" + regionId, 5 * MINUTE, () => api.region.getById({ regionId }));
const getHq = (api, muId) => cached("muhq:" + muId, 10 * MINUTE, () => api.upgrade.getUpgradeByTypeAndEntity({ upgradeType: "headquarters", muId }));

export function validBonusQuery(battleId, userId) {
  return ID.test(battleId) && ID.test(userId);
}

export async function loadBattleBonus(api, battleId, userId) {
  const [battle, user, config] = await Promise.all([
    cached("battle:" + battleId, MINUTE, () => api.battle.getById({ battleId })),
    cached("userfull:" + userId, 5 * MINUTE, () => api.user.getUserById({ userId })),
    getGameConfig(api)
  ]);
  if (!battle || !battle.attacker || !battle.defender) {
    const error = new Error("Battle not found.");
    error.status = 404;
    throw error;
  }
  if (!user) {
    const error = new Error("Player not found.");
    error.status = 404;
    throw error;
  }

  const rules = config?.battle ?? {};
  const userCountry = idOf(user.country);
  const userMu = idOf(user.mu);

  const [countries, regions, hq, loot] = await Promise.all([
    Promise.all(["attacker", "defender"].map(side => {
      const id = idOf(battle[side].country);
      return id ? getCountry(api, id).catch(() => null) : null;
    })),
    Promise.all(["attacker", "defender"].map(side => {
      const id = idOf(battle[side].region);
      return id ? getRegion(api, id).catch(() => null) : null;
    })),
    userMu ? getHq(api, userMu).catch(() => null) : null,
    api.battleLootSummary.getByBattleAndUser({ battleId, userId }).catch(() => null)
  ]);

  let userAlliance = null;
  if (userCountry) {
    const mine = await getCountry(api, userCountry).catch(() => null);
    userAlliance = mine?.allianceId ?? null;
  }

  const hqLevel = hq && hq.status === "active" ? num(hq.level) : 0;
  const hqBonus = hqLevel ? upgradeBonus(config, "headquarters", hqLevel, "attackBonus") : 0;

  const sides = ["attacker", "defender"].map((side, index) => {
    const data = battle[side];
    const country = countries[index];
    const region = regions[index];
    const countryId = idOf(data.country);
    const patriot = Boolean(userCountry) && userCountry === countryId;
    const allies = Array.isArray(country?.allies) ? country.allies.map(idOf) : [];
    const ally = !patriot && Boolean(userCountry) && (allies.includes(userCountry) || (userAlliance && userAlliance === country?.allianceId));
    const countryOrders = (Array.isArray(data.countryOrders) ? data.countryOrders : []).map(idOf);
    const muOrders = (Array.isArray(data.muOrders) ? data.muOrders : []).map(idOf);

    const items = [];
    const add = (key, label, percent, applies, note) => items.push({ key, label, percent, applies: Boolean(applies) && percent !== 0, note: note || null });

    add("patriot", "Patriot (your country fights here)", num(rules.patrioticBonusPercent), patriot);
    add("alliance", "Alliance (your country is an ally of this side)", num(rules.allianceDamagesBonusPercent), ally);
    add("countryOrder", "Your country ordered this battle", num(rules.countryOrderBonusPercent), userCountry && countryOrders.includes(userCountry));
    add("muOrder", "Your military unit ordered this battle", num(rules.muOrderBonusPercent), userMu && muOrders.includes(userMu));
    add("muHq", hqLevel ? "Military unit headquarters (level " + hqLevel + ")" : "Military unit headquarters", hqBonus, hqBonus > 0);

    const levels = region?.activeUpgradeLevels ?? {};
    const regionType = side === "defender" ? "bunker" : "base";
    const regionLevel = num(levels[regionType]);
    const regionFull = regionLevel ? upgradeBonus(config, regionType, regionLevel, side === "defender" ? "defenseBonus" : "attackBonus") : 0;
    const regionBonus = patriot ? regionFull : ally ? regionFull / 2 : 0;
    const regionLabel = (side === "defender" ? "Bunker" : "Military base") + (regionLevel ? " (level " + regionLevel + ")" : "");
    add("region", regionLabel, regionBonus || regionFull, regionBonus > 0, ally && regionBonus > 0 ? "Allies get half" : null);

    const notLinked = region && region.isLinkedToCapital === false;
    add("noCapital", "Region not linked to the capital", num(rules.regionNotLinkedToCapitalMalusPercent), notLinked);

    const total = Math.max(-100, items.reduce((sum, item) => sum + (item.applies ? item.percent : 0), 0));
    return {
      side,
      country: countryId,
      countryName: typeof country?.name === "string" ? country.name : null,
      countryCode: typeof country?.code === "string" ? country.code : null,
      regionName: typeof region?.name === "string" ? region.name : null,
      yours: patriot || ally,
      items,
      total,
      bountyPer1k: num(data.moneyPer1kDamages),
      bountyPool: num(data.moneyPool)
    };
  });

  let result = null;
  if (loot && (num(loot.hits) > 0 || num(loot.totalDmg) > 0)) {
    result = {
      hits: num(loot.hits),
      damage: num(loot.totalDmg),
      case1: num(loot.case1Count),
      case2: num(loot.case2Count),
      bounty: num(loot.totalMoneyFromBounty),
      contract: num(loot.totalMoneyFromContract),
      toolboxes: num(loot.toolboxCount),
      items: (Array.isArray(loot.poolLoot) ? loot.poolLoot : [])
        .map(entry => ({ code: typeof entry?.item?.code === "string" ? entry.item.code : null, rank: num(entry?.rank), pool: entry?.pool === "battle" ? "battle" : "round" }))
        .filter(entry => entry.code)
    };
  }

  // The side to preselect: where the player already fought, else the side they belong to.
  let suggested = sides.find(side => side.yours)?.side ?? "attacker";
  if (result && userCountry) {
    const own = sides.find(side => side.country === userCountry);
    if (own) suggested = own.side;
  }

  return {
    battleId,
    isActive: Boolean(battle.isActive),
    suggested,
    sides,
    result,
    manual: ["Sworn enemy", "Defensive pact", "Mercenary contract", "Resistance", "Government effects"]
  };
}
