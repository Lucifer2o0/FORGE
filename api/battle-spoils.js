import { createAPIClient } from "@wareraprojects/api";
import { cached, mapLimit, MINUTE } from "./_shared.js";

// War spoils, as WarEra pays them (checked 2026-12-16 against finished battles):
// every 200K damage dealt in a round by both sides adds one item to that round's
// spoils, and every 500K damage in the whole battle adds one to the battle's
// spoils. The players with the most damage (both sides merged) get one item each,
// the best items going to the top ranks.
//
// This route returns the damage ladders of recently finished battles so the gear
// planner can estimate which rank a build reaches and what it wins there.

const api = createAPIClient({
  apiKey: process.env.WARERA_API_KEY,
  timeoutMs: 15000
});

const ROUND_DAMAGE_PER_ITEM = 200000;
const BATTLE_DAMAGE_PER_ITEM = 500000;
const BATTLES = 6;
const LADDER = 100;

function send(res, status, body) {
  res.setHeader("Cache-Control", status === 200 ? "public, s-maxage=1800, stale-while-revalidate=3600" : "no-store");
  return res.status(status).json(body);
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

async function ladder(scope) {
  const page = await api.battleRanking.getRanking({ ...scope, dataType: "damage", type: "user", side: "merged", limit: LADDER });
  const items = Array.isArray(page?.items) ? page.items : [];
  return items
    .map(item => ({ rank: num(item?.rank), damage: num(item?.value) }))
    .filter(row => row.rank >= 1 && row.damage > 0)
    .sort((a, b) => a.rank - b.rank);
}

async function battleSpoils(battle) {
  const history = Array.isArray(battle?.roundsHistory) ? battle.roundsHistory : [];
  const roundIds = Array.isArray(battle?.rounds) ? battle.rounds : [];
  const rounds = await mapLimit(roundIds.slice(0, history.length), 2, async (roundId, index) => {
    const round = history[index];
    const total = num(round?.attackerDamages) + num(round?.defenderDamages);
    if (!(total > 0) || typeof roundId !== "string") return null;
    return { total, items: Math.floor(total / ROUND_DAMAGE_PER_ITEM), ladder: await ladder({ roundId }) };
  });
  const total = num(battle?.attacker?.damages) + num(battle?.defender?.damages);
  return {
    battle: { total, items: Math.floor(total / BATTLE_DAMAGE_PER_ITEM), ladder: await ladder({ battleId: battle._id }) },
    rounds: rounds.filter(round => round && round.ladder.length)
  };
}

function load() {
  return cached("battle-spoils", 30 * MINUTE, async () => {
    const response = await api.battle.getBattles({ isActive: false, limit: BATTLES });
    const battles = (Array.isArray(response?.items) ? response.items : []).filter(b => typeof b?._id === "string");
    const samples = (await mapLimit(battles, 3, battleSpoils)).filter(s => s && s.battle.ladder.length);
    if (!samples.length) throw new Error("No finished battles with rankings.");
    return { roundDamagePerItem: ROUND_DAMAGE_PER_ITEM, battleDamagePerItem: BATTLE_DAMAGE_PER_ITEM, samples, fetchedAt: new Date().toISOString() };
  });
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return send(res, 405, { error: "Method not allowed." });
  }
  try {
    return send(res, 200, await load());
  } catch (error) {
    const status = Number(error?.data?.httpStatus ?? error?.cause?.status ?? 502);
    if (status === 429) return send(res, 429, { error: "WarEra API rate limit reached. Please wait and try again." });
    console.error("FORGE battle spoils failed:", error?.message ?? error);
    return send(res, 502, { error: "War spoils data is temporarily unavailable." });
  }
}
