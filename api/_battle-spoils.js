import { cached, HOUR, mapLimit } from "./_shared.js";

// War spoils, as WarEra pays them (checked 2026-12-16 against finished battles):
// every 200K damage dealt in a round by both sides adds one item to that round's
// spoils, and every 500K damage in the whole battle adds one to the battle's
// spoils. The players with the most damage (both sides merged) get one item each,
// the best items going to the top ranks.
//
// /api/war-overview?view=spoils returns the damage ladders of recently finished battles so the gear
// planner can estimate which rank a build reaches and what it wins there.

const ROUND_DAMAGE_PER_ITEM = 200000;
const BATTLE_DAMAGE_PER_ITEM = 500000;
const BATTLES = 30;   // the newest few are mostly small battles, where a build ranks too high
const LADDER_PAGES = 3;   // of 100 players; most rounds pay more than 100 items

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

// Keeps every top rank, then about one in each 15%: the planner interpolates between them.
export function thinLadder(rows) {
  let next = 0;
  return rows.filter((row, index) => {
    if (index < next && index < rows.length - 1) return false;
    next = Math.max(index + 1, Math.ceil((index + 1) * 1.15) - 1);
    return true;
  });
}

async function ladder(api, scope) {
  const items = [];
  let cursor;
  for (let page = 0; page < LADDER_PAGES; page++) {
    const response = await api.battleRanking.getRanking({ ...scope, dataType: "damage", type: "user", side: "merged", limit: 100, ...(cursor ? { cursor } : {}) });
    items.push(...(Array.isArray(response?.items) ? response.items : []));
    cursor = response?.nextCursor;
    if (!cursor) break;
  }
  return thinLadder(items
    .map(item => ({ rank: num(item?.rank), damage: num(item?.value) }))
    .filter(row => row.rank >= 1 && row.damage > 0)
    .sort((a, b) => a.rank - b.rank));
}

async function battleSpoils(api, battle) {
  const history = Array.isArray(battle?.roundsHistory) ? battle.roundsHistory : [];
  const roundIds = Array.isArray(battle?.rounds) ? battle.rounds : [];
  const rounds = await mapLimit(roundIds.slice(0, history.length), history.length, async (roundId, index) => {
    const round = history[index];
    const total = num(round?.attackerDamages) + num(round?.defenderDamages);
    if (!(total > 0) || typeof roundId !== "string") return null;
    return { total, items: Math.floor(total / ROUND_DAMAGE_PER_ITEM), ladder: await ladder(api, { roundId }) };
  });
  const total = num(battle?.attacker?.damages) + num(battle?.defender?.damages);
  return {
    battle: { total, items: Math.floor(total / BATTLE_DAMAGE_PER_ITEM), ladder: await ladder(api, { battleId: battle._id }) },
    rounds: rounds.filter(round => round && round.ladder.length)
  };
}

// Kept in its own module because the Vercel plan allows a limited number of routes.
export function loadBattleSpoils(api) {
  // All at once, so the API client can batch the calls into a few requests.
  return cached("battle-spoils", 6 * HOUR, async () => {
    const response = await api.battle.getBattles({ isActive: false, limit: BATTLES });
    const battles = (Array.isArray(response?.items) ? response.items : []).filter(b => typeof b?._id === "string");
    const samples = (await mapLimit(battles, BATTLES, battle => battleSpoils(api, battle))).filter(s => s && s.battle.ladder.length);
    if (!samples.length) throw new Error("No finished battles with rankings.");
    return { roundDamagePerItem: ROUND_DAMAGE_PER_ITEM, battleDamagePerItem: BATTLE_DAMAGE_PER_ITEM, samples, fetchedAt: new Date().toISOString() };
  });
}
