import { createAPIClient } from "@wareraprojects/api";
import { cached, getAllCountries, getFinishedRound, getRegion, mapLimit, MINUTE, refuse } from "./_shared.js";
import { loadBattleSpoils } from "./_battle-spoils.js";
import { loadBattleBonus, validBonusQuery } from "./_battle-bonus.js";
import { getTeamFields, getTournament } from "./_tournament-team.js";

const api = createAPIClient({
  apiKey: process.env.WARERA_API_KEY,
  timeoutMs: 15000
});

function send(res, status, body) {
  res.setHeader("Cache-Control", status === 200 ? "public, s-maxage=30, stale-while-revalidate=60" : "no-store");
  return res.status(status).json(body);
}

function finite(value) {
  return value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value)) ? Number(value) : null;
}

// Ticks of a round come every two minutes, and the page counts on from one to the
// next, so a known tick time stays useful for a while.
function getNextTick(battleId, roundId) {
  return cached("nextTick:" + roundId, 10 * MINUTE, async () => {
    const live = await api.battle.getLiveBattleData({ battleId });
    if (!live?.round?.nextTickAt) throw new Error("No tick time yet.");
    return live.round.nextTickAt;
  });
}

// Names, pictures and the tick time of one battle. The list works without them.
function getLabels(battle) {
  const roundId = typeof battle?.currentRound === "string" ? battle.currentRound : battle?.currentRound?._id;
  return Promise.all([
    getTeamFields(api, battle?.attacker),
    getTeamFields(api, battle?.defender),
    battle ? getRegion(api, battle).catch(() => null) : null,
    getTournament(api, battle).catch(() => null),
    roundId ? getNextTick(battle._id, roundId).catch(() => null) : null
  ]);
}

// Every active battle: WarEra returns them in pages of up to 100.
async function getActiveBattles() {
  const battles = new Map();
  let cursor;
  for (let page = 0; page < 5; page++) {
    const response = await api.battle.getBattles({ isActive: true, limit: 100, ...(cursor ? { cursor } : {}) });
    for (const battle of Array.isArray(response?.items) ? response.items : []) battles.set(battle?._id, battle);
    cursor = response?.nextCursor;
    if (!cursor) break;
  }
  return [...battles.values()];
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return send(res, 405, { error: "Method not allowed." });
  }
  if (refuse(req, res, { params: ["view", "battle", "user"] })) return;

  if (req.query?.view === "bonus") {
    const battleId = typeof req.query.battle === "string" ? req.query.battle.trim().toLowerCase() : "";
    const userId = typeof req.query.user === "string" ? req.query.user.trim().toLowerCase() : "";
    if (!validBonusQuery(battleId, userId)) return send(res, 400, { error: "A valid battle ID and player ID are required." });
    try {
      const body = await loadBattleBonus(api, battleId, userId);
      return send(res, 200, body);
    } catch (error) {
      if (error?.status === 404) return send(res, 404, { error: error.message });
      console.error("FORGE battle bonus failed:", error?.message ?? error);
      return send(res, 502, { error: "Battle bonus data is temporarily unavailable." });
    }
  }

  if (req.query?.view === "spoils") {
    try {
      const body = await loadBattleSpoils(api);
      res.setHeader("Cache-Control", "public, s-maxage=1800, stale-while-revalidate=3600");
      return res.status(200).json(body);
    } catch (error) {
      console.error("FORGE battle spoils failed:", error?.message ?? error);
      return send(res, 502, { error: "War spoils data is temporarily unavailable." });
    }
  }

  try {
    const battles = await getActiveBattles();
    const warIds = [...new Set(battles.map(battle => battle?.war).filter(id => typeof id === "string"))];
    // Asked for all battles at once, so the client can put them in few requests.
    const labels = new Map();
    const [warResults, countriesResult] = await Promise.all([
      Promise.allSettled(warIds.map(warId => api.war.getById({ warId }))),
      getAllCountries(api).then(value => ({ status: "fulfilled", value })).catch(reason => ({ status: "rejected", reason })),
      Promise.all(battles.map(async battle => labels.set(battle, await getLabels(battle))))
    ]);
    const wars = new Map();
    const countries = new Map();
    if (countriesResult.status === "fulfilled" && Array.isArray(countriesResult.value)) {
      countriesResult.value.forEach(country => {
        if (typeof country?._id === "string" && typeof country?.name === "string") {
          countries.set(country._id, { name: country.name, code: country.code ?? null });
        }
      });
    }
    warResults.forEach((result, index) => {
      if (result.status === "fulfilled" && result.value) wars.set(warIds[index], result.value);
    });

    // At most 6 battles load their round history at once; finished rounds are
    // cached, so a warm instance only fetches rounds it has not seen yet.
    const items = await mapLimit(battles, 6, async battle => {
      const war = typeof battle?.war === "string" ? wars.get(battle.war) : null;
      const attackerCountryId = battle?.attacker?.country ?? null;
      const defenderCountryId = battle?.defender?.country ?? null;
      const activeRoundId = battle?.currentRound && typeof battle.currentRound === "object" ? battle.currentRound._id
        : typeof battle?.currentRound === "string" ? battle.currentRound : null;
      const historyIds = Array.isArray(battle?.rounds)
        ? battle.rounds.filter(id => typeof id === "string" && id !== activeRoundId).slice(-3)
        : [];
      const [attackerTeam, defenderTeam, region, tournament, nextTickAt] = labels.get(battle);
      const historyResults = await Promise.allSettled(historyIds.map(roundId => getFinishedRound(api, roundId)));
      const currentRound = battle?.currentRound && typeof battle.currentRound === "object" ? battle.currentRound : null;
      const roundHistory = historyResults
        .filter(result => result.status === "fulfilled" && result.value)
        .map(result => {
          const round = result.value;
          const winner = round.wonBy ?? null;
          const winnerSide = winner === attackerCountryId || String(winner).toLowerCase() === "attacker" ? "attacker"
            : winner === defenderCountryId || String(winner).toLowerCase() === "defender" ? "defender"
            : finite(round.attacker?.points) !== null && finite(round.defender?.points) !== null && Number(round.attacker.points) !== Number(round.defender.points)
              ? (Number(round.attacker.points) > Number(round.defender.points) ? "attacker" : "defender") : null;
          return { number: finite(round.number), winner: winnerSide };
        });
      return {
        id: battle?._id ?? null,
        warId: battle?.war ?? null,
        type: battle?.type ?? null,
        isActive: battle?.isActive === true,
        createdAt: battle?.createdAt ?? null,
        currentRound: finite(currentRound?.number),
        roundDamage: {
          attacker: finite(currentRound?.attacker?.damages),
          defender: finite(currentRound?.defender?.damages)
        },
        roundPoints: {
          attacker: finite(currentRound?.attacker?.points),
          defender: finite(currentRound?.defender?.points)
        },
        nextTickAt,
        region,
        tournament,
        roundHistory,
        roundsToWin: finite(battle?.roundsToWin),
        attacker: {
          countryId: battle?.attacker?.country ?? null,
          countryName: countries.get(battle?.attacker?.country)?.name ?? null,
          countryCode: countries.get(battle?.attacker?.country)?.code ?? null,
          damages: finite(battle?.attacker?.damages),
          hitCount: finite(battle?.attacker?.hitCount),
          wonRounds: finite(battle?.attacker?.wonRoundsCount),
          ...attackerTeam
        },
        defender: {
          countryId: battle?.defender?.country ?? null,
          countryName: countries.get(battle?.defender?.country)?.name ?? null,
          countryCode: countries.get(battle?.defender?.country)?.code ?? null,
          damages: finite(battle?.defender?.damages),
          hitCount: finite(battle?.defender?.hitCount),
          wonRounds: finite(battle?.defender?.wonRoundsCount),
          ...defenderTeam
        },
        war: war ? {
          isActive: war.isActive === true,
          createdAt: war.createdAt ?? null,
          attacker: {
            countryId: war.attacker?.country ?? null,
            countryName: countries.get(war.attacker?.country)?.name ?? null,
            countryCode: countries.get(war.attacker?.country)?.code ?? null,
            damages: finite(war.attacker?.damages),
            wonBattles: finite(war.attacker?.wonBattlesCount),
            wonRounds: finite(war.attacker?.wonRoundsCount)
          },
          defender: {
            countryId: war.defender?.country ?? null,
            countryName: countries.get(war.defender?.country)?.name ?? null,
            countryCode: countries.get(war.defender?.country)?.code ?? null,
            damages: finite(war.defender?.damages),
            wonBattles: finite(war.defender?.wonBattlesCount),
            wonRounds: finite(war.defender?.wonRoundsCount)
          }
        } : null
      };
    });

    const activeWarIds = new Set(items.filter(Boolean).map(item => item.warId).filter(Boolean));
    return send(res, 200, {
      items: items.filter(Boolean),
      activeWars: activeWarIds.size,
      countryCount: countries.size,
      fetchedAt: new Date().toISOString()
    });
  } catch (error) {
    const status = Number(error?.data?.httpStatus ?? error?.cause?.status ?? 502);
    if (status === 429) return send(res, 429, { error: "WarEra API rate limit reached. Please wait and try again." });
    console.error("FORGE war overview failed:", error?.message ?? error);
    return send(res, 502, { error: "WarEra battle data is temporarily unavailable." });
  }
}
