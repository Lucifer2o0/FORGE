import { cached, getAllCountries, getGameConfig, HOUR, mapLimit, MINUTE } from "./_shared.js";
import { getTeamFields } from "./_tournament-team.js";

// What one player did today and during their last pill.
//
// WarEra has no list of a player's hits by time, so this adds up what it does have:
//   battleLootSummary: damage and rewards of one player in one battle; it is created at their first hit there
//   battleRanking of a round: the same player's damage in that round, with the time of their first and last hit
//   rankingSnapshot: the player's total damage at the end of each day (UTC)
// Damage from a round that the player also fought in outside the window cannot be split, so it is reported
// as `unsure`. The daily totals often prove that part to be smaller, or zero.
//
// Served by /api/war-overview?view=session&user=<id> (Vercel caps the number of API routes).

const DAY = 24 * HOUR;
const RANKING_PAGES = 6;   // of 100 players

const time = value => { const ms = value ? new Date(value).getTime() : NaN; return Number.isFinite(ms) ? ms : null; };
const num = value => (Number.isFinite(Number(value)) ? Number(value) : 0);
const iso = ms => new Date(ms).toISOString();

// The pill gives a buff and then a debuff, and the game shows only when the current one ends.
export function pillWindow(buffs, stats, now) {
  const buff = num(stats?.buffDurationHours) * HOUR, debuff = num(stats?.debuffDurationHours) * HOUR;
  if (!buff) return null;
  const buffEnd = buffs?.buffCodes?.includes("cocain") ? time(buffs.buffEndAt) : null;
  if (buffEnd && buffEnd > now) return { state: "active", from: buffEnd - buff, to: now, until: buffEnd };
  const debuffEnd = buffs?.debuffCodes?.includes("cocain") ? time(buffs.debuffEndAt) : null;
  if (debuffEnd && debuffEnd > now) return { state: "debuff", from: debuffEnd - debuff - buff, to: debuffEnd - debuff, until: debuffEnd };
  return null;
}

// The most damage the player can have dealt from `from` until now: their total minus the total at the end of
// the day before. null when there is no such day.
export function damageCeiling(total, history, from) {
  const day = iso(from).slice(0, 10);
  const before = history.filter(row => row?.day < day && Number.isFinite(row.value)).at(-1);
  return before && Number.isFinite(total) ? Math.max(0, total - before.value) : null;
}

// How much the player's whole wealth (coins, items, gear and factories at market price) changed since the end of
// yesterday, UTC. The game saves it once a day, so no other window can have it. null when yesterday is not saved.
export function wealthToday(now, history, today) {
  const yesterday = iso(Date.parse(today) - DAY).slice(0, 10), before = history.find(row => row?.day === yesterday)?.value;
  return Number.isFinite(now) && Number.isFinite(before) ? now - before : null;
}

// fights: [{ battle, parts: [{ first, last, damage }] }], one part for each round or for the whole battle.
export function sumWindow(fights, { from, to }, ceiling = null) {
  const rows = fights.map(({ battle, parts }) => {
    let sure = 0, unsure = 0;
    for (const part of parts) {
      if (part.first > to || part.last < from) continue;
      if (part.first >= from && part.last <= to) sure += part.damage;
      else unsure += part.damage;
    }
    return { battle, sure, unsure };
  });
  const sure = rows.reduce((sum, row) => sum + row.sure, 0);
  const room = ceiling === null ? Infinity : Math.max(0, ceiling - sure);
  const unsure = Math.min(room, rows.reduce((sum, row) => sum + row.unsure, 0));
  const battles = rows
    .map(row => ({ battle: row.battle, damage: row.sure + Math.min(room, row.unsure), unsure: Math.min(room, row.unsure) }))
    .filter(row => row.damage > 0);
  return { damage: sure + unsure, unsure, battles };
}

// Battles that were still running at `from`. Battles last less than a day, so two days back is enough.
async function recentBattles(api, from) {
  const all = await cached("battles:recent", MINUTE / 2, async () => {
    const items = [];
    let cursor;
    for (let page = 0; page < 4; page++) {
      const response = await api.battle.getBattles({ limit: 100, ...(cursor ? { cursor } : {}) });
      items.push(...(Array.isArray(response?.items) ? response.items : []));
      cursor = response?.nextCursor;
      if (!cursor || time(items.at(-1)?.createdAt) < Date.now() - 2 * DAY) break;
    }
    return items;
  });
  return all.filter(battle => battle?._id && (battle.isActive || time(battle.endedAt) >= from));
}

// The player's damage in each round. All rounds are read one page at a time, together, so each step is one
// request, and reading stops as soon as the rounds add up to the player's damage in the whole battle.
async function findInRounds(api, roundIds, userId, total) {
  const parts = [];
  let open = roundIds.map(roundId => ({ roundId })), left = total;
  for (let page = 0; page < RANKING_PAGES && open.length && left > 0; page++) {
    open = (await Promise.all(open.map(async ({ roundId, cursor }) => {
      const response = await api.battleRanking.getRanking({ roundId, dataType: "damage", type: "user", side: "merged", limit: 100, ...(cursor ? { cursor } : {}) });
      const row = (response?.items ?? []).find(item => item?.user === userId);
      if (row) {
        parts.push({ first: time(row.createdAt), last: time(row.updatedAt), damage: num(row.value) });
        left -= num(row.value);
        return null;
      }
      return response?.nextCursor ? { roundId, cursor: response.nextCursor } : null;
    }))).filter(Boolean);
  }
  return { parts, left };
}

async function loadParts(api, battle, summary, userId, windows) {
  const whole = { first: time(summary.createdAt), last: battle.isActive ? time(summary.updatedAt) : time(battle.endedAt), damage: num(summary.totalDmg) };
  const rounds = (Array.isArray(battle.rounds) ? battle.rounds : []).filter(id => typeof id === "string");
  const cut = windows.some(({ from, to }) => whole.first <= to && whole.last >= from && (whole.first < from || whole.last > to));
  if (!cut || rounds.length < 2) return [whole];
  const load = () => findInRounds(api, rounds, userId, whole.damage);
  const { parts, left } = battle.isActive ? await load() : await cached("parts:" + battle._id + userId, HOUR, load);
  // Damage that no round showed (a very low rank): somewhere in this battle, at an unknown time.
  return left > 0 ? [...parts, { ...whole, damage: left }] : parts;
}

const itemOf = item => (typeof item?.code === "string" ? { code: item.code, stats: item.skills ?? {} } : null);

// The side that won a finished battle.
function winnerOf({ isActive, attacker, defender }) {
  const lead = num(attacker?.wonRoundsCount) - num(defender?.wonRoundsCount);
  return isActive || !lead ? null : lead > 0 ? "attacker" : "defender";
}

function rewards(summary) {
  return {
    hits: num(summary.hits),
    total: num(summary.totalDmg),
    gold: num(summary.totalMoneyFromBounty) + num(summary.totalMoneyFromContract),
    case1: num(summary.case1Count),
    case2: num(summary.case2Count),
    items: (Array.isArray(summary.poolLoot) ? summary.poolLoot : []).map(entry => itemOf(entry?.item)).filter(Boolean)
  };
}

export async function loadBattleSession(api, userId) {
  const now = Date.now(), dayStart = now - DAY;
  const [user, skills, equipment, config, history, wealth, battles, countries] = await Promise.all([
    api.user.getUserLite({ userId }),
    api.user.getUserSkills({ userId }).catch(() => null),
    api.inventory.fetchCurrentEquipment({ userId }).catch(() => null),
    getGameConfig(api),
    api.rankingSnapshot.getHistory({ entityId: userId, rankingType: "userDamages", range: "7d" }).catch(() => []),
    api.rankingSnapshot.getHistory({ entityId: userId, rankingType: "userWealth", range: "7d" }).catch(() => []),
    recentBattles(api, dayStart),
    getAllCountries(api).catch(() => [])
  ]);
  if (!user) return null;

  const pill = pillWindow(user.buffs, config?.items?.cocain?.flatStats, now);
  const today = iso(now).slice(0, 10);
  const windows = { today: { from: Date.parse(today), to: now }, ...(pill ? { pill } : {}) };

  // Asked together, these go out as one batch, which WarEra counts as one request.
  let failed = 0;
  const summaries = await Promise.all(battles.map(battle => api.battleLootSummary.getByBattleAndUser({ battleId: battle._id, userId }).catch(error => {
    if (Number(error?.data?.httpStatus) !== 404) failed++;   // 404: the player did not fight there
    return null;
  })));
  if (battles.length && failed === battles.length) throw new Error("No battle summary could be loaded.");

  const fought = battles.map((battle, index) => ({ battle, summary: summaries[index] })).filter(item => num(item.summary?.totalDmg) > 0);
  const names = new Map(countries.map(country => [country._id, { countryName: country.name ?? null, countryCode: country.code ?? null }]));
  const fights = (await mapLimit(fought, 4, async ({ battle, summary }) => {
    const [parts, attacker, defender] = await Promise.all([
      loadParts(api, battle, summary, userId, Object.values(windows)).catch(() => { failed++; return []; }),
      ...["attacker", "defender"].map(async side => ({ ...names.get(battle[side]?.country), ...await getTeamFields(api, battle[side]) }))
    ]);
    return { parts, battle: { id: battle._id, isActive: battle.isActive === true, winner: winnerOf(battle), attacker, defender, firstHitAt: summary.createdAt, ...rewards(summary) } };
  })).filter(Boolean);

  const total = Number.isFinite(user.stats?.damagesCount) ? user.stats.damagesCount : null;
  const days = Array.isArray(history) ? history : [];
  const daily = days.slice(1).map((row, index) => ({ day: row.day, damage: Math.max(0, row.value - days[index].value) }));
  if (total !== null && days.length && days.at(-1).day < today) daily.push({ day: today, damage: Math.max(0, total - days.at(-1).value) });

  const bar = skill => (skill ? { now: num(skill.currentBarValue), max: num(skill.total), perHour: num(skill.hourlyBarRegen) } : null);
  return {
    player: { id: user._id, username: user.username ?? null, avatarUrl: user.avatarUrl ?? null, level: user.leveling?.level ?? null, militaryRank: user.militaryRank ?? null, rankBonusPercent: skills?.skills?.attack?.militaryRankPercent ?? null },
    windows: Object.fromEntries(Object.entries(windows).map(([key, window]) => [key, {
      ...sumWindow(fights, window, damageCeiling(total, days, window.from)),
      from: iso(window.from), to: iso(window.to),
      ...(key === "today" ? { wealth: wealthToday(user.rankings?.userWealth?.value, Array.isArray(wealth) ? wealth : [], today) } : {}),
      ...(window.state ? { state: window.state, until: iso(window.until) } : {})
    }])),
    health: bar(skills?.skills?.health),
    hunger: bar(skills?.skills?.hunger),
    // What the player wears now, for the cost of their hits. The game does not show what they wore earlier.
    gear: equipment ? {
      weapon: itemOf(equipment.weapon),
      other: ["helmet", "chest", "gloves", "pants", "boots"].map(slot => itemOf(equipment[slot])).filter(Boolean),
      ammo: typeof equipment.ammo === "string" ? equipment.ammo : null,
      armorPercent: num(skills?.skills?.armor?.totalAfterSoftCap),
      dodgePercent: num(skills?.skills?.dodge?.totalAfterSoftCap)
    } : null,
    daily,
    incomplete: failed > 0,
    fetchedAt: iso(now)
  };
}
