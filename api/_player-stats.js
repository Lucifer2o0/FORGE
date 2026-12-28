import { cached, getAllCountries, getGameConfig, HOUR, mapLimit, MINUTE, nextBatch } from "./_shared.js";
import { dayOf, finite, list, time } from "./_alliance-stats.js";
import { pillWindow } from "./_battle-session.js";
import { dailyChanges, dailyGains } from "./_country-stats.js";
import { openPillLog, pillDays } from "./_pill-log.js";
import { getTeamFields } from "./_tournament-team.js";

// The numbers of one player's page, served by /api/player-profile?id=<id>&view=stats|wars (Vercel caps the number
// of API routes). Every number is read from WarEra; nothing is estimated.

const DAY = 24 * HOUR;
const DAYS = 30;
const WAR_DAYS = 14;
const WAR_PAGES = 2;   // of 100 battles in one answer
const WEALTH = ["companies", "items", "money", "equipments", "weapons"];
const RANKS = { damage: "userDamages", weeklyDamage: "weeklyUserDamages", wealth: "userWealth", bounty: "userBounty", contracts: "userMercenaryEarnings", cases: "userCasesOpened" };

const bar = skill => (skill ? { now: finite(skill.currentBarValue), max: finite(skill.total), perHour: finite(skill.hourlyBarRegen) } : null);
const history = (api, userId, rankingType) => api.rankingSnapshot.getHistory({ entityId: userId, rankingType, range: "90d" }).then(list);

export async function loadPlayerStats(api, userId) {
  await nextBatch();
  const [user, skills, config, ...saved] = await Promise.all([
    api.user.getUserById({ userId }), api.user.getUserSkills({ userId }).catch(() => null), getGameConfig(api),
    ...Object.values(RANKS).map(type => history(api, userId, type).catch(() => null))
  ]);
  if (!user) return null;
  const now = Date.now(), today = dayOf(now), weekAgo = dayOf(now - 7 * DAY), stats = config?.items?.cocain?.flatStats;
  const rows = Object.fromEntries(Object.keys(RANKS).map((key, index) => [key, saved[index]]));
  const total = key => finite(user.rankings?.[RANKS[key]]?.value);
  const days = (key, count) => (rows[key] ? count(rows[key], total(key), today).slice(-DAYS) : null);
  const pill = pillWindow(user.buffs, stats, now);
  const { entry, since } = await openPillLog(user, stats, now);
  const wealth = user.stats?.wealth, damage = days("damage", dailyGains);
  // Players who have not fought since Monday are not in the week's ranking.
  const monday = dayOf(now - (new Date(now).getUTCDay() + 6) % 7 * DAY), week = damage?.filter(row => row.day >= monday).reduce((sum, row) => sum + row.value, 0) ?? null;
  return {
    today,
    health: bar(skills?.skills?.health), hunger: bar(skills?.skills?.hunger),
    // rankBefore: the place at the end of the day 7 days ago.
    ranks: Object.fromEntries(Object.entries(RANKS).map(([key, type]) => [key, {
      value: total(key) ?? (key === "weeklyDamage" ? week : null), rank: finite(user.rankings?.[type]?.rank), tier: user.rankings?.[type]?.tier ?? null,
      rankBefore: finite(rows[key]?.find(row => row.day === weekAgo)?.rank)
    }])),
    damage, bounty: days("bounty", dailyGains), contracts: days("contracts", dailyGains), wealth: days("wealth", dailyChanges),
    wealthParts: wealth ? Object.fromEntries(WEALTH.map(key => [key, finite(wealth[key]) ?? 0])) : null,
    pill: {
      now: pill && { state: pill.state, until: new Date(pill.until).toISOString() },
      hours: { buff: finite(stats?.buffDurationHours), debuff: finite(stats?.debuffDurationHours) },
      days: pillDays(entry, now, DAYS), since
    },
    fetchedAt: new Date(now).toISOString()
  };
}

// ---- Wars ----

const slimSide = side => ({ country: side?.country ?? null, tournamentTeam: side?.tournamentTeam ?? null, rounds: finite(side?.wonRoundsCount) ?? 0 });

// One page of all battles, newest first, shared by every player's page.
const battlePage = (api, cursor) => cached("battlePage:" + (cursor ?? ""), 5 * MINUTE, async () => {
  const answer = await api.battle.getBattles({ limit: 100, ...(cursor ? { cursor } : {}) });
  return {
    next: answer?.nextCursor ?? null,
    battles: list(answer).filter(battle => battle?._id).map(battle => ({
      id: battle._id, type: battle.type ?? "war", isActive: battle.isActive === true, from: time(battle.createdAt),
      to: battle.isActive ? Infinity : time(battle.endedAt ?? battle.updatedAt), attacker: slimSide(battle.attacker), defender: slimSide(battle.defender)
    }))
  };
});

// The battles that ran on a day on which the player dealt damage, or on a day that is not saved.
export function mayHaveFought(battle, quietDays) {
  for (let at = Date.parse(dayOf(battle.from)); at <= Math.min(battle.to, Date.now()); at += DAY) if (!quietDays.has(dayOf(at))) return true;
  return false;
}

// WarEra has no list of a player's battles, so this asks for the player's own summary in each one. `nextCursor`
// asks for the older battles; the page adds the answers up.
export async function loadPlayerWars(api, userId, cursor) {
  const since = Date.parse(dayOf(Date.now())) - (WAR_DAYS - 1) * DAY, today = dayOf(Date.now());
  const saved = cached("damageDays:" + userId, 5 * MINUTE, () => history(api, userId, "userDamages")).catch(() => []);
  const found = [], reads = [];
  let next = cursor ?? null;
  for (let page = 0; page < WAR_PAGES; page++) {
    const answer = await battlePage(api, next);
    found.push(...answer.battles.filter(battle => battle.from >= since));
    next = answer.next;
    if (!next || !(answer.battles.at(-1)?.from >= since)) { next = null; break; }
  }
  // Today is never quiet: its damage is not saved yet.
  const quiet = new Set(dailyGains(await saved, null, today).filter(row => row.value === 0).map(row => row.day));
  let missing = 0;
  for (const battle of found.filter(item => mayHaveFought(item, quiet))) {
    reads.push(api.battleLootSummary.getByBattleAndUser({ battleId: battle.id, userId }).then(summary => ({ battle, summary }), error => {
      if (Number(error?.data?.httpStatus) !== 404) missing++;   // 404: the player did not fight there
      return null;
    }));
  }
  const fought = (await Promise.all(reads)).filter(row => finite(row?.summary?.totalDmg) > 0);
  const countries = new Map((await getAllCountries(api).catch(() => [])).map(country => [country._id, { countryName: country.name ?? null, countryCode: country.code ?? null }]));
  const items = await mapLimit(fought, 8, async ({ battle, summary }) => {
    const [attacker, defender] = await Promise.all(["attacker", "defender"].map(async key => ({ ...countries.get(battle[key].country), rounds: battle[key].rounds, ...await getTeamFields(api, battle[key]) })));
    const lead = attacker.rounds - defender.rounds;
    return {
      id: battle.id, type: battle.type, isActive: battle.isActive, attacker, defender, winner: battle.isActive || !lead ? null : lead > 0 ? "attacker" : "defender",
      firstHitAt: summary.createdAt, damage: finite(summary.totalDmg), hits: finite(summary.hits) ?? 0,
      bounty: finite(summary.totalMoneyFromBounty) ?? 0, contract: finite(summary.totalMoneyFromContract) ?? 0,
      cases: (finite(summary.case1Count) ?? 0) + (finite(summary.case2Count) ?? 0),
      loot: list(summary.poolLoot).map(entry => entry?.item?.code).filter(code => typeof code === "string")
    };
  });
  return { days: WAR_DAYS, checked: found.length, missing, items: items.filter(Boolean), nextCursor: next, oldest: found.length ? dayOf(Math.min(...found.map(battle => battle.from))) : null, fetchedAt: new Date().toISOString() };
}
