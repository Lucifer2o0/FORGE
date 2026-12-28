import { cached, getAllCountries, getGameConfig, HOUR, mapLimit, MINUTE } from "./_shared.js";
import { dayOf, finite, getRecentBattles, idOf, list, loadCountryLive, memberIds, time, WINDOW_DAYS, windowStart } from "./_alliance-stats.js";
import { pillWindow } from "./_battle-session.js";

// The numbers of one country's page, served by /api/community-country?id=<id> and its &view=history|pills|battles|live
// (Vercel caps the number of API routes). Every number is read from WarEra; nothing is estimated.
export { loadCountryLive };

const DAY = 24 * HOUR;
const HISTORY_DAYS = 30;
const PILL_PAGES = 4;   // of 100 players in one answer
const TOP_FIGHTERS = 10;

// ---- The page itself ----

// Who stands with a country and who stands against it, as the game's own country page has it: an ally shares its
// alliance or a defensive pact; an enemy is at war with it or is a sworn enemy, from either side.
// WarEra also returns an `allies` list, but the game shows it nowhere and it holds countries that attack each other.
export function relationsOf(country, countries, members, pacts) {
  const id = country._id, bonus = new Map(pacts.map(pact => [pact.partner, pact.bonusPercent]));
  const allies = [], enemies = [];
  for (const other of countries) {
    if (!other?._id || other._id === id) continue;
    const row = { id: other._id, name: other.name, code: other.code ?? null, weeklyDamage: finite(other.rankings?.weeklyCountryDamages?.value) ?? 0 };
    const alliance = members.has(other._id), pact = Boolean(country.defensivePacts?.includes(other._id));
    const sworn = country.enemy === other._id || other.enemy === id;
    const war = Boolean(country.warsWith?.includes(other._id) || other.warsWith?.includes(id));
    if (alliance || pact) allies.push({ ...row, alliance, pact, pactBonus: pact ? finite(bonus.get(other._id)) : null });
    if (sworn || war) enemies.push({ ...row, sworn, war });
  }
  const byDamage = (a, b) => b.weeklyDamage - a.weeklyDamage;
  return { allies: allies.sort(byDamage), enemies: enemies.sort((a, b) => b.sworn - a.sworn || byDamage(a, b)) };
}

export async function loadCountry(api, countryId) {
  const [country, countries, diplomacy, government] = await Promise.all([
    api.country.getCountryById({ countryId }), getAllCountries(api),
    api.countryDiplomacy.getByCountry({ countryId }).catch(() => null), api.government.getByCountryId({ countryId }).catch(() => null)
  ]);
  if (!country) return null;
  const presidentId = idOf(government?.president);
  const [alliance, party, president] = await Promise.all([
    country.allianceId ? api.alliance.getById({ allianceId: country.allianceId }) : null,
    country.rulingParty ? api.party.getById({ partyId: country.rulingParty }).catch(() => null) : null,
    presidentId ? api.user.getUserLite({ userId: presidentId }).catch(() => null) : null
  ]);
  const ranking = key => ({ value: finite(country.rankings?.[key]?.value), rank: finite(country.rankings?.[key]?.rank) });
  const income = country.income ?? null;
  return {
    country: {
      id: country._id, name: country.name, code: country.code ?? null, countries: countries.length,
      population: finite(country.currentPopulation), govType: country.govType ?? null,
      active: ranking("countryActivePopulation"),
      development: { value: finite(country.currentDevelopment), rank: finite(country.rankings?.countryDevelopment?.rank) },
      // Its regions still belong to it (core), but it holds none of them now.
      occupied: country.currentDevelopment === 0 && country.coreDevelopment > 0,
      damage: ranking("countryDamages"), weeklyDamage: ranking("weeklyCountryDamages"),
      regions: ranking("countryRegionDiff"), wealth: ranking("countryWealth"), bounty: ranking("countryBounty"),
      incomeTax: finite(country.taxes?.income),
      // The game saves the state's income by the hour and shows it by the day.
      income: income && Object.fromEntries(Object.entries(income).map(([key, value]) => [key, (finite(value) ?? 0) * 24])),
      resources: Object.fromEntries(Object.entries(country.strategicResources?.resources ?? {}).map(([key, regions]) => [key, list(regions).length])),
      alliance: alliance && { id: alliance._id, name: alliance.name ?? "Alliance", image: alliance.avatarUrl ?? null, members: memberIds(alliance).length },
      party: party?.name ?? null,
      president: president && { id: president._id, username: president.username ?? "Unknown player", avatar: president.avatarUrl ?? null, level: finite(president.leveling?.level), militaryRank: finite(president.militaryRank) },
      ...relationsOf(country, countries, new Set(alliance ? memberIds(alliance) : []), list(diplomacy?.defensivePacts))
    },
    fetchedAt: new Date().toISOString()
  };
}

// ---- Damage and money by day ----

// WarEra saves each total at the end of the day (UTC), so a day is the difference between two saves. A day whose
// earlier save is missing cannot be known, and is left out. Today runs from the last save until now.
export const dailyGains = (history, now, today) => dailyChanges(history, now, today).map(row => ({ ...row, value: Math.max(0, row.value) }));

// The same for a total that can also go down.
export function dailyChanges(history, now, today) {
  const rows = history.filter(row => typeof row?.day === "string" && Number.isFinite(row.value) && row.day < today);
  if (now !== null) rows.push({ day: today, value: now });
  return rows.flatMap(({ day, value }, index) => {
    const before = rows[index - 1];
    return before && Date.parse(day) - Date.parse(before.day) === DAY ? [{ day, value: value - before.value }] : [];
  });
}

export async function loadCountryHistory(api, countryId) {
  const history = rankingType => api.rankingSnapshot.getHistory({ entityId: countryId, rankingType, range: "1y" }).then(list);
  const [country, damages, bounties, wealth, developments, players] = await Promise.all([
    api.country.getCountryById({ countryId }), ...["countryDamages", "countryBounty", "countryWealth", "countryDevelopment", "countryActivePopulation"].map(history)
  ]);
  if (!country) return null;
  const today = dayOf(Date.now()), now = key => finite(country.rankings?.[key]?.value);
  const levels = (rows, key) => [...rows.filter(row => row?.day < today).map(row => row.value), now(key)].filter(Number.isFinite).slice(-HISTORY_DAYS);
  return {
    today,
    damage: dailyGains(damages, now("countryDamages"), today).slice(-HISTORY_DAYS),
    bounty: dailyGains(bounties, now("countryBounty"), today).slice(-HISTORY_DAYS),
    wealth: levels(wealth, "countryWealth"), development: levels(developments, "countryDevelopment"), players: levels(players, "countryActivePopulation"),
    fetchedAt: new Date().toISOString()
  };
}

// ---- Pills ----

// WarEra has no count of pills, so this reads every player of the country. A big country has thousands of them:
// one answer holds a few hundred, and `nextCursor` asks for the rest. The page adds the answers up.
export async function loadCountryPills(api, countryId, cursor) {
  return cached("pills:" + countryId + ":" + (cursor ?? ""), 5 * MINUTE, async () => {
    const config = getGameConfig(api), reads = [];
    let next = cursor;
    for (let page = 0; page < PILL_PAGES; page++) {
      const answer = await api.user.getUsersByCountry({ countryId, limit: 100, ...(next ? { cursor: next } : {}) });
      reads.push(mapLimit(list(answer), 100, user => api.user.getUserLite({ userId: idOf(user) })));
      next = answer?.nextCursor;
      if (!next) break;
    }
    const users = (await Promise.all(reads)).flat();
    return { ...countPills(users, (await config)?.items?.cocain?.flatStats, Date.now()), nextCursor: next ?? null, fetchedAt: new Date().toISOString() };
  });
}

// users: WarEra players, null for one that could not be read.
export function countPills(users, stats, now) {
  const known = users.filter(Boolean), ends = [];
  let debuff = 0, online = 0;
  const fighters = known.map(user => {
    const pill = pillWindow(user.buffs, stats, now);
    if (pill?.state === "active") ends.push(pill.until);
    if (pill?.state === "debuff") debuff++;
    if (time(user.dates?.lastConnectionAt) > now - DAY) online++;
    return {
      id: user._id, username: user.username ?? "Unknown player", avatar: user.avatarUrl ?? null, level: finite(user.leveling?.level),
      militaryRank: finite(user.militaryRank), damage: finite(user.rankings?.weeklyUserDamages?.value) ?? 0, pill: pill?.state ?? null
    };
  });
  return {
    players: known.length, missing: users.length - known.length, online, debuff, ends: ends.sort((a, b) => a - b),
    hours: { buff: finite(stats?.buffDurationHours), debuff: finite(stats?.debuffDurationHours) },
    fighters: fighters.filter(user => user.damage > 0).sort((a, b) => b.damage - a.damage).slice(0, TOP_FIGHTERS)
  };
}

// ---- Battles ----

export async function loadCountryBattles(api, countryId) {
  const [all, countryList] = await Promise.all([getRecentBattles(api), getAllCountries(api).catch(() => [])]);
  const countries = new Map(countryList.map(country => [country?._id, country])), since = windowStart();
  const own = all.filter(battle => battle.attacker.country === countryId || battle.defender.country === countryId);
  const side = part => ({ ...part, countryId: part.country, countryName: countries.get(part.country)?.name ?? null, countryCode: countries.get(part.country)?.code ?? null, member: part.country === countryId });
  const record = { days: WINDOW_DAYS, attacks: 0, defences: 0, won: 0, lost: 0, running: 0 };
  for (const battle of own) {
    if (time(battle.createdAt) < since) continue;
    const mine = battle.attacker.country === countryId ? "attacker" : "defender", other = mine === "attacker" ? "defender" : "attacker";
    record[mine === "attacker" ? "attacks" : "defences"]++;
    if (battle.isActive) record.running++;
    else if (battle[mine].rounds !== battle[other].rounds) record[battle[mine].rounds > battle[other].rounds ? "won" : "lost"]++;
  }
  return {
    record,
    active: own.filter(battle => battle.isActive).map(({ id, type, round, roundsToWin, attacker, defender }) => ({ id, type, round, roundsToWin, attacker: side(attacker), defender: side(defender) }))
      .sort((a, b) => b.attacker.damage + b.defender.damage - a.attacker.damage - a.defender.damage),
    fetchedAt: new Date().toISOString()
  };
}
