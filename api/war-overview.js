import { createAPIClient } from "@wareraprojects/api";
import { getAllCountries, getFinishedRound, mapLimit, refuse } from "./_shared.js";
import { loadBattleSpoils } from "./_battle-spoils.js";
import { loadBattleBonus, validBonusQuery } from "./_battle-bonus.js";
import { loadBattleSession } from "./_battle-session.js";
import { getTeamFields } from "./_tournament-team.js";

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

// The bounty a side still pays: the coins left in its pool, and the pay for 1,000 damage.
function bounty(side) {
  const left = finite(side?.moneyPool), per1k = finite(side?.moneyPer1kDamages);
  return left > 0 && per1k > 0 ? { left, per1k } : null;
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
  if (refuse(req, res, { params: ["view", "battle", "user"], cost: req.query?.view === "session" ? 4 : 1 })) return;

  if (req.query?.view === "session") {
    const userId = typeof req.query.user === "string" ? req.query.user.trim().toLowerCase() : "";
    if (!/^[a-f0-9]{24}$/.test(userId)) return send(res, 400, { error: "A valid player ID is required." });
    try {
      const body = await loadBattleSession(api, userId);
      return body ? send(res, 200, body) : send(res, 404, { error: "Player not found." });
    } catch (error) {
      const status = Number(error?.data?.httpStatus ?? error?.cause?.status);
      if (status === 404) return send(res, 404, { error: "Player not found." });
      if (status === 429) return send(res, 429, { error: "WarEra API rate limit reached. Please wait and try again." });
      console.error("FORGE battle session failed:", error?.message ?? error);
      return send(res, 502, { error: "Damage data is temporarily unavailable." });
    }
  }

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
      res.setHeader("Cache-Control", "public, s-maxage=21600, stale-while-revalidate=86400");
      return res.status(200).json(body);
    } catch (error) {
      console.error("FORGE battle spoils failed:", error?.message ?? error);
      return send(res, 502, { error: "War spoils data is temporarily unavailable." });
    }
  }

  try {
    const battles = await getActiveBattles();
    const warIds = [...new Set(battles.map(battle => battle?.war).filter(id => typeof id === "string"))];
    const [warResults, countriesResult] = await Promise.all([
      Promise.allSettled(warIds.map(warId => api.war.getById({ warId }))),
      getAllCountries(api).then(value => ({ status: "fulfilled", value })).catch(reason => ({ status: "rejected", reason }))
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
      const [attackerTeam, defenderTeam] = await Promise.all([getTeamFields(api, battle?.attacker), getTeamFields(api, battle?.defender)]);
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
        roundHistory,
        roundsToWin: finite(battle?.roundsToWin),
        attacker: {
          countryId: battle?.attacker?.country ?? null,
          countryName: countries.get(battle?.attacker?.country)?.name ?? null,
          countryCode: countries.get(battle?.attacker?.country)?.code ?? null,
          damages: finite(battle?.attacker?.damages),
          hitCount: finite(battle?.attacker?.hitCount),
          wonRounds: finite(battle?.attacker?.wonRoundsCount),
          bounty: bounty(battle?.attacker),
          ...attackerTeam
        },
        defender: {
          countryId: battle?.defender?.country ?? null,
          countryName: countries.get(battle?.defender?.country)?.name ?? null,
          countryCode: countries.get(battle?.defender?.country)?.code ?? null,
          damages: finite(battle?.defender?.damages),
          hitCount: finite(battle?.defender?.hitCount),
          wonRounds: finite(battle?.defender?.wonRoundsCount),
          bounty: bounty(battle?.defender),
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
