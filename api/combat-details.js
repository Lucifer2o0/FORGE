import { createAPIClient } from "@wareraprojects/api";

const api = createAPIClient({
  apiKey: process.env.WARERA_API_KEY,
  timeoutMs: 15000
});

function send(res, status, body) {
  res.setHeader("Cache-Control", status === 200 ? "public, s-maxage=15, stale-while-revalidate=30" : "no-store");
  return res.status(status).json(body);
}

function numberOrNull(value) {
  return value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value)) ? Number(value) : null;
}

function mapHits(hits) {
  return (Array.isArray(hits) ? hits : []).slice(0, 30).map(hit => ({
    id: hit?._id ?? null,
    userId: hit?.user ?? null,
    hitAt: hit?.hitAt ?? null,
    damages: numberOrNull(hit?.damages),
    isCriticalHit: hit?.isCriticalHit === true,
    isMissed: hit?.isMissed === true,
    ammo: hit?.ammo ?? null,
    weapon: hit?.weapon ? {
      code: hit.weapon.code ?? null,
      attack: numberOrNull(hit.weapon.skills?.attack),
      criticalChance: numberOrNull(hit.weapon.skills?.criticalChance),
      state: numberOrNull(hit.weapon.state),
      maxState: numberOrNull(hit.weapon.maxState)
    } : null
  }));
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return send(res, 405, { error: "Method not allowed." });
  }

  const battleId = typeof req.query?.id === "string" ? req.query.id.trim() : "";
  if (!/^[a-f0-9]{24}$/i.test(battleId)) {
    return send(res, 400, { error: "Enter a valid 24-character WarEra battle ID." });
  }

  try {
    const [battleResult, liveResult] = await Promise.allSettled([
      api.battle.getById({ battleId }),
      api.battle.getLiveBattleData({ battleId })
    ]);

    if (battleResult.status !== "fulfilled" || !battleResult.value) {
      const error = battleResult.status === "rejected" ? battleResult.reason : null;
      const status = Number(error?.data?.httpStatus ?? error?.cause?.status ?? 502);
      if (status === 429) return send(res, 429, { error: "WarEra API rate limit reached. Please wait and try again." });
      return send(res, 404, { error: "Battle not found or unavailable from WarEra." });
    }

    const battle = battleResult.value;
    const countryIds = [...new Set([battle.attacker?.country, battle.defender?.country].filter(id => typeof id === "string"))];
    const countryResults = await Promise.allSettled(countryIds.map(countryId => api.country.getCountryById({ countryId })));
    const countries = new Map();
    countryResults.forEach((result, index) => {
      if (result.status === "fulfilled" && result.value) {
        countries.set(countryIds[index], { name: result.value.name ?? null, code: result.value.code ?? null });
      }
    });
    const live = liveResult.status === "fulfilled" ? liveResult.value : null;
    const historyIds = Array.isArray(battle.rounds)
      ? battle.rounds.filter(id => typeof id === "string" && (!battle.isActive || id !== battle.currentRound)).slice(-3)
      : [];
    const historyResults = await Promise.allSettled(historyIds.map(roundId => api.round.getById({ roundId })));
    const roundHistory = historyResults.filter(result => result.status === "fulfilled" && result.value).map(result => {
      const winner = result.value.wonBy ?? null;
      const winnerSide = winner === battle.attacker?.country || String(winner).toLowerCase() === "attacker" ? "attacker"
        : winner === battle.defender?.country || String(winner).toLowerCase() === "defender" ? "defender"
        : numberOrNull(result.value.attacker?.points) !== null && numberOrNull(result.value.defender?.points) !== null && Number(result.value.attacker.points) !== Number(result.value.defender.points)
          ? (Number(result.value.attacker.points) > Number(result.value.defender.points) ? "attacker" : "defender") : null;
      return { number: numberOrNull(result.value.number), winner: winnerSide };
    });
    const roundId = live?.round?.roundId ?? (typeof battle.currentRound === "string" ? battle.currentRound : null);
    let lastHits = null;
    let roundDetails = null;
    if (typeof roundId === "string") {
      const [roundResult, hitsResult] = await Promise.allSettled([
        api.round.getById({ roundId }),
        api.round.getLastHits({ roundId })
      ]);
      if (roundResult.status === "fulfilled") roundDetails = roundResult.value;
      if (hitsResult.status === "fulfilled") lastHits = hitsResult.value;
      else console.warn("FORGE combat last-hit lookup failed:", hitsResult.reason?.message ?? hitsResult.reason);
    }

    return send(res, 200, {
      battle: {
        id: battle._id,
        warId: battle.war ?? null,
        type: battle.type ?? null,
        isActive: battle.isActive === true,
        createdAt: battle.createdAt ?? null,
        endedAt: battle.endedAt ?? null,
        roundsToWin: numberOrNull(battle.roundsToWin),
        attacker: {
          countryId: battle.attacker?.country ?? null,
          countryName: countries.get(battle.attacker?.country)?.name ?? null,
          countryCode: countries.get(battle.attacker?.country)?.code ?? null,
          damages: numberOrNull(battle.attacker?.damages),
          hitCount: numberOrNull(battle.attacker?.hitCount),
          wonRounds: numberOrNull(battle.attacker?.wonRoundsCount)
        },
        defender: {
          countryId: battle.defender?.country ?? null,
          countryName: countries.get(battle.defender?.country)?.name ?? null,
          countryCode: countries.get(battle.defender?.country)?.code ?? null,
          damages: numberOrNull(battle.defender?.damages),
          hitCount: numberOrNull(battle.defender?.hitCount),
          wonRounds: numberOrNull(battle.defender?.wonRoundsCount)
        }
      },
      roundHistory,
      roundHistory,
      round: live?.round ? {
        id: live.round.roundId ?? roundId,
        number: numberOrNull(roundDetails?.number),
        isActive: live.round.isActive === true,
        nextTickAt: live.round.nextTickAt ?? null,
        actualTickPoints: numberOrNull(live.round.actualTickPoints),
        attackerDamages: numberOrNull(live.round.attackerDamages),
        attackerPoints: numberOrNull(live.round.attackerPoints),
        defenderDamages: numberOrNull(live.round.defenderDamages),
        defenderPoints: numberOrNull(live.round.defenderPoints)
      } : null,
      lastHits: lastHits ? {
        attacker: mapHits(lastHits.attacker),
        defender: mapHits(lastHits.defender)
      } : null,
      fetchedAt: new Date().toISOString()
    });
  } catch (error) {
    const status = Number(error?.data?.httpStatus ?? error?.cause?.status ?? 502);
    if (status === 429) return send(res, 429, { error: "WarEra API rate limit reached. Please wait and try again." });
    console.error("FORGE combat lookup failed:", error?.message ?? error);
    return send(res, 502, { error: "WarEra combat data is temporarily unavailable." });
  }
}
