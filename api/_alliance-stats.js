import { cached, getAllCountries, HOUR, mapLimit, MINUTE } from "./_shared.js";

// The charts of one alliance's page, served by /api/community-alliances?id=<id>&view=damage|units|battles
// (Vercel caps the number of API routes). Every number is read from WarEra; nothing is estimated.
//
//   damage:  the alliance's damage on each of the last 30 days (UTC), from rankingSnapshot
//   units:   its military units with the most damage
//   battles: its running battles, and for the last 7 days whom it attacked and what was paid on its battles
//   live:    its damage in the battles running now, for the counter at the top
//   country: one member country since it joined (&country=<id>)

const DAY = 24 * HOUR;
export const WINDOW_DAYS = 7;
const TOP_UNITS = 20;
const MONTH_DAYS = 30;
const MEMBER_EVENTS = ["allianceMemberJoined", "allianceMemberLeft", "allianceMemberExcluded"];

export const list = value => (Array.isArray(value) ? value : Array.isArray(value?.items) ? value.items : []);
export const finite = value => (value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value)) ? Number(value) : null);
export const time = value => new Date(value ?? NaN).getTime();
export const dayOf = ms => new Date(ms).toISOString().slice(0, 10);
const nextDay = day => dayOf(Date.parse(day) + DAY);
export const windowStart = () => Date.parse(dayOf(Date.now())) - (WINDOW_DAYS - 1) * DAY;   // today and the 6 days before it (UTC)
const isMonday = day => new Date(day).getUTCDay() === 1;
export const idOf = value => (typeof value === "string" ? value : value?._id ?? null);

export const memberIds = alliance => list(alliance?.memberCountries)
  .filter(entry => entry?.suspended !== true)
  .map(entry => idOf(entry?.country ?? entry?.countryId))
  .filter(Boolean);

// Reads pages until `enough(items)` or the end. Cursors come one by one, so pages cannot be read together.
async function readPages(load, enough, maxPages) {
  const items = [];
  let cursor;
  for (let page = 0; page < maxPages; page++) {
    const response = await load(cursor ? { cursor } : {});
    items.push(...list(response));
    cursor = response?.nextCursor;
    if (!cursor) return { items, complete: true };
    if (enough(items)) return { items, complete: true };
  }
  return { items, complete: false };
}

// ---- Damage per day ----

// WarEra saves the alliance's weekly damage at the end of each day, and the week restarts on Monday (UTC), so a
// day is the difference between two saves. When a country joins or leaves, that difference also holds the
// country's earlier days, so those days are added up from the member countries instead.
//   weekly:    [{ day, value }] of the alliance
//   changes:   [{ day, country, joined }] of its members
//   members:   the ids of today's members
//   countries: Map(id -> Map(day -> total damage)), needed only when `changes` is not empty
export function dailyDamage({ weekly, changes, members, countries }) {
  const saved = new Map(weekly.map(row => [row.day, row.value]));
  return weekly.flatMap(({ day, value }) => {
    const before = dayOf(Date.parse(day) - DAY);
    if (!changes.some(change => change.day === day)) {
      if (isMonday(day)) return [{ day, damage: value }];
      return saved.has(before) ? [{ day, damage: Math.max(0, value - saved.get(before)) }] : [];
    }
    let damage = 0;
    for (const id of membersOn(day, members, changes)) {
      const now = countries.get(id)?.get(day), then = countries.get(id)?.get(before);
      if (now === undefined || then === undefined) return [];
      damage += Math.max(0, now - then);
    }
    return [{ day, damage }];
  });
}

// Who was in the alliance at the end of a day: today's members, with every later change undone.
export function membersOn(day, members, changes) {
  const ids = new Set(members);
  for (const change of changes.filter(change => change.day > day).sort((a, b) => b.at - a.at)) {
    if (change.joined) ids.delete(change.country);
    else ids.add(change.country);
  }
  return [...ids];
}

async function memberChanges(api, allianceId, since) {
  const { items, complete } = await cached("allianceEvents", 10 * MINUTE, () => readPages(
    page => api.event.getEventsPaginated({ limit: 100, eventTypes: MEMBER_EVENTS, ...page }),
    rows => time(rows.at(-1)?.createdAt) < Date.now() - 32 * DAY, 6));
  if (!complete) throw new Error("The alliance member history is incomplete.");
  return items
    .filter(event => event?.data?.allianceId === allianceId && dayOf(time(event.createdAt)) >= since)
    .map(event => ({ day: dayOf(time(event.createdAt)), at: time(event.createdAt), country: idOf(event.data.country), joined: event.data.type === "allianceMemberJoined" }));
}

export async function loadAllianceDamage(api, allianceId) {
  const [alliance, history] = await Promise.all([
    api.alliance.getById({ allianceId }),
    api.rankingSnapshot.getHistory({ entityId: allianceId, rankingType: "allianceWeeklyDamages", range: "30d" })
  ]);
  if (!alliance) return null;
  const weekly = list(history).filter(row => typeof row?.day === "string" && Number.isFinite(row.value));
  const today = dayOf(Date.now());
  if (!weekly.length) return { days: [], today: null, fetchedAt: new Date().toISOString() };

  const members = memberIds(alliance);
  const changes = await memberChanges(api, allianceId, weekly[0].day);
  const saved = new Set(weekly.map(row => row.day));
  const ids = [...new Set(changes.filter(change => saved.has(change.day)).flatMap(change => membersOn(change.day, members, changes)))];
  const histories = await Promise.all(ids.map(id =>
    api.rankingSnapshot.getHistory({ entityId: id, rankingType: "countryDamages", range: "30d" }).catch(() => [])));
  const countries = new Map(ids.map((id, index) => [id, new Map(list(histories[index]).map(row => [row.day, row.value]))]));

  // Today is not saved yet: the live weekly total minus yesterday's save.
  const last = weekly.at(-1), live = finite(alliance.rankings?.allianceWeeklyDamages?.value);
  const known = live !== null && last.day < today && !changes.some(change => change.day === today);
  const sofar = !known ? null : isMonday(today) ? live : nextDay(last.day) === today ? Math.max(0, live - last.value) : null;
  return {
    days: dailyDamage({ weekly, changes, members, countries }),
    today: sofar === null ? null : { day: today, damage: sofar },
    fetchedAt: new Date().toISOString()
  };
}

// ---- Military units ----

// Every unit in the game with its country. WarEra cannot list the units of one country, so all alliances share this.
function getAllUnits(api) {
  return cached("allUnits", HOUR, async () => {
    const { items, complete } = await readPages(page => api.mu.getManyPaginated({ limit: 100, ...page }), () => false, 60);
    if (!complete) throw new Error("The unit list is longer than expected.");
    return items.map(unit => ({
      id: unit?._id ?? null, name: unit?.name ?? "Military Unit", image: unit?.avatarUrl ?? null, countryId: idOf(unit?.country),
      members: Array.isArray(unit?.members) ? unit.members.length : null,
      damage: finite(unit?.rankings?.muDamages?.value) ?? 0
    }));
  });
}

export async function loadAllianceUnits(api, allianceId) {
  const [alliance, units, countries] = await Promise.all([api.alliance.getById({ allianceId }), getAllUnits(api), getAllCountries(api).catch(() => [])]);
  if (!alliance) return null;
  const members = new Set(memberIds(alliance)), codes = new Map(countries.map(country => [country?._id, country]));
  const all = units.filter(unit => members.has(unit.countryId)).sort((a, b) => b.damage - a.damage), own = all.filter(unit => unit.damage > 0);
  const byCountry = {};
  for (const { countryId, id, name, image, damage } of all) {
    const row = (byCountry[countryId] ??= { total: 0, top: [] });
    row.total++;
    if (row.top.length < 3 && damage > 0) row.top.push({ id, name, image, damage });
  }
  return {
    total: own.length,
    items: own.slice(0, TOP_UNITS).map(({ countryId, ...unit }) => ({ ...unit, countryName: codes.get(countryId)?.name ?? null, countryCode: codes.get(countryId)?.code ?? null })),
    byCountry,
    fetchedAt: new Date().toISOString()
  };
}

// ---- Battles ----

const slimSide = side => ({ country: idOf(side?.country), damage: finite(side?.damages) ?? 0, rounds: finite(side?.wonRoundsCount) ?? 0 });

// Every battle of the last 7 days, without its hits. Tournament battles are between teams, not countries.
export function getRecentBattles(api) {
  return cached("allianceBattles", 5 * MINUTE, async () => {
    const since = windowStart();
    const { items, complete } = await readPages(page => api.battle.getBattles({ limit: 100, ...page }), rows => time(rows.at(-1)?.createdAt) < since, 25);
    if (!complete) throw new Error("The battle list is longer than expected.");
    return items.filter(battle => battle?._id && battle.type !== "tournament" && (battle.isActive === true || time(battle.createdAt) >= since)).map(battle => {
      const round = typeof battle.currentRound === "object" ? battle.currentRound : null;
      const sides = Object.fromEntries(["attacker", "defender"].map(side => {
        const slim = slimSide(battle[side]);
        // A running battle adds a round's damage to the side only when the round ends.
        return [side, { ...slim, damage: slim.damage + (battle.isActive ? finite(round?.[side]?.damages) ?? 0 : 0) }];
      }));
      return { id: battle._id, type: battle.type, isActive: battle.isActive === true, createdAt: battle.createdAt, round: finite(round?.number), roundsToWin: finite(battle.roundsToWin), ...sides };
    });
  });
}

// Bounties and mercenary contracts paid to the fighters of one side.
async function loadPaid(api, battleId, side) {
  const { items, complete } = await readPages(
    page => api.battleRanking.getRanking({ battleId, dataType: "money", type: "user", side, limit: 100, ...page }), () => false, 40);
  if (!complete) throw new Error("The money ranking is longer than expected.");
  return items.reduce((sum, row) => sum + (finite(row?.value) ?? 0), 0);
}
const getPaid = (api, battle, side) =>
  cached("paid:" + battle.id + side, battle.isActive ? 5 * MINUTE : 12 * HOUR, () => loadPaid(api, battle.id, side));

// The countries that the members attacked, most attacks first. A revolt is a battle a country starts to free its own region.
export function rankEnemies(battles, members, sworn) {
  const rows = new Map();
  for (const battle of battles) {
    const target = battle.defender.country;
    if (!members.has(battle.attacker.country) || !target || members.has(target)) continue;
    const row = rows.get(target) ?? { countryId: target, attacks: 0, revolts: 0, sworn: sworn.get(target) ?? 0 };
    if (battle.type === "resistance") row.revolts++;
    else row.attacks++;
    rows.set(target, row);
  }
  return [...rows.values()].sort((a, b) => b.attacks + b.revolts - a.attacks - a.revolts || b.attacks - a.attacks);
}

export async function loadAllianceBattles(api, allianceId) {
  const [alliance, all, countryList] = await Promise.all([api.alliance.getById({ allianceId }), getRecentBattles(api), getAllCountries(api).catch(() => [])]);
  if (!alliance) return null;
  const members = new Set(memberIds(alliance)), countries = new Map(countryList.map(country => [country?._id, country]));
  const name = id => ({ countryId: id, countryName: countries.get(id)?.name ?? null, countryCode: countries.get(id)?.code ?? null });
  const own = all.filter(battle => members.has(battle.attacker.country) || members.has(battle.defender.country));

  const since = windowStart();
  const recent = own.filter(battle => time(battle.createdAt) >= since);
  const sworn = new Map();
  for (const id of members) {
    const enemy = idOf(countries.get(id)?.enemy);
    if (enemy) sworn.set(enemy, (sworn.get(enemy) ?? 0) + 1);
  }

  const sides = recent.flatMap(battle => ["attacker", "defender"].filter(side => members.has(battle[side].country)).map(side => ({ battle, side })));
  const paid = await mapLimit(sides, 50, ({ battle, side }) => getPaid(api, battle, side));
  const dates = Array.from({ length: WINDOW_DAYS }, (_, index) => dayOf(since + index * DAY));
  const money = new Map(), daily = new Map(dates.map(day => [day, 0]));
  sides.forEach(({ battle, side }, index) => {
    const row = money.get(battle[side].country) ?? { paid: 0, battles: 0, fought: 0, won: 0, days: dates.map(() => 0) };
    money.set(battle[side].country, row);
    row.fought++;
    if (!battle.isActive && battle[side].rounds > battle[side === "attacker" ? "defender" : "attacker"].rounds) row.won++;
    if (!paid[index]) return;
    const day = dayOf(time(battle.createdAt));
    row.battles++;
    row.paid += paid[index];
    row.days[dates.indexOf(day)] += paid[index];
    daily.set(day, daily.get(day) + paid[index]);
  });

  return {
    days: WINDOW_DAYS,
    active: own.filter(battle => battle.isActive).map(({ id, type, round, roundsToWin, attacker, defender }) => ({
      id, type, round, roundsToWin,
      attacker: { ...attacker, ...name(attacker.country), member: members.has(attacker.country) },
      defender: { ...defender, ...name(defender.country), member: members.has(defender.country) }
    })).sort((a, b) => b.attacker.damage + b.defender.damage - a.attacker.damage - a.defender.damage),
    enemies: rankEnemies(recent, members, sworn).map(row => ({ ...row, ...name(row.countryId) })),
    money: {
      total: [...money.values()].reduce((sum, row) => sum + row.paid, 0),
      missing: paid.filter(value => value === null).length,
      days: [...daily].map(([day, value]) => ({ day, paid: value })),   // by the day the battle started
      items: [...money].map(([id, row]) => ({ ...name(id), ...row })).sort((a, b) => b.paid - a.paid)
    },
    fetchedAt: new Date().toISOString()
  };
}

// ---- Live damage ----

// The damage of every alliance (or every country) in the war battles running now. All come in one answer, so they share it.
function getLiveDamage(api, type) {
  return cached("liveDamage:" + type, 8000, async () => {
    const battles = await cached("liveBattles", MINUTE, async () => {
      const { items } = await readPages(page => api.battle.getBattles({ isActive: true, limit: 100, ...page }), () => false, 5);
      return items.filter(battle => battle?._id && battle.type !== "tournament").map(battle => battle._id);
    });
    const rankings = await Promise.all(battles.map(battleId => api.battleRanking.getRanking({ battleId, dataType: "damage", type, side: "merged", limit: 100 })));
    const totals = new Map();
    for (const row of rankings.flatMap(list)) {
      const id = idOf(row?.[type]), total = totals.get(id) ?? { damage: 0, battles: 0 };
      totals.set(id, { damage: total.damage + (finite(row?.value) ?? 0), battles: total.battles + 1 });
    }
    return { totals, at: Date.now() };
  });
}

async function loadLive(api, type, id) {
  const { totals, at } = await getLiveDamage(api, type);
  return { ...(totals.get(id) ?? { damage: 0, battles: 0 }), fetchedAt: new Date(at).toISOString() };
}
export const loadAllianceLive = (api, allianceId) => loadLive(api, "alliance", allianceId);
export const loadCountryLive = (api, countryId) => loadLive(api, "country", countryId);

// ---- One member country ----

// The growth of a total since the country joined. WarEra's saves do not go back forever: when the country joined
// before the first one, the growth starts after that save, and `from` says so.
//   history: [{ day, value, rank }] at the end of each day   now: the total at this moment
export function growthSince(history, now, joinedDay, today) {
  const rows = history.filter(row => row.day < today);
  if (!rows.length || now === null) return null;
  const before = rows.filter(row => row.day < joinedDay).at(-1);
  const start = before ?? rows[0], later = rows.filter(row => row.day > start.day);
  const points = [...later, { day: today, value: now }];
  let last = start.value;
  const days = points.map(({ day, value }) => { const gain = value - last; last = value; return { day, value: gain }; });
  return { from: days[0].day, complete: Boolean(before), total: now - start.value, startValue: start.value, startRank: start.rank ?? null, days };
}

async function findJoinDate(api, allianceId, countryId) {
  const match = event => event?.data?.allianceId === allianceId && idOf(event.data.country) === countryId;
  const { items } = await cached("joined:" + allianceId + countryId, HOUR, () => readPages(
    page => api.event.getEventsPaginated({ limit: 100, countryId, eventTypes: ["allianceMemberJoined"], ...page }), rows => rows.some(match), 6));
  return items.find(match)?.createdAt ?? null;
}

export async function loadAllianceCountry(api, allianceId, countryId) {
  const history = rankingType => api.rankingSnapshot.getHistory({ entityId: countryId, rankingType, range: "1y" }).then(list);
  const [alliance, country, joined, damages, bounties, developments, populations] = await Promise.all([
    api.alliance.getById({ allianceId }), api.country.getCountryById({ countryId }), findJoinDate(api, allianceId, countryId),
    history("countryDamages"), history("countryBounty"), history("countryDevelopment"), history("countryActivePopulation")
  ]);
  if (!alliance || !country || !memberIds(alliance).includes(countryId)) return null;
  const today = dayOf(Date.now()), joinedAt = joined ?? alliance.createdAt, joinedDay = dayOf(time(joinedAt)), rankings = country.rankings ?? {};
  const grow = (rows, ranking) => growthSince(rows, finite(rankings[ranking]?.value), joinedDay, today);
  const damage = grow(damages, "countryDamages"), bounty = grow(bounties, "countryBounty");
  const change = (rows, ranking) => { const growth = grow(rows, ranking); return growth && { now: finite(rankings[ranking]?.value), change: growth.total }; };
  const monthStart = dayOf(Date.parse(today) - (MONTH_DAYS - 1) * DAY);
  return {
    id: countryId, name: country.name ?? null, code: country.code ?? null, joinedAt,
    damage: damage && { ...damage, month: damage.days.filter(row => row.day >= monthStart).reduce((sum, row) => sum + row.value, 0), rank: finite(rankings.countryDamages?.rank) },
    bounty,
    development: change(developments, "countryDevelopment"),
    players: change(populations, "countryActivePopulation"),
    fetchedAt: new Date().toISOString()
  };
}
