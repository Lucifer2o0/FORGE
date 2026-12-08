import { createAPIClient } from "@wareraprojects/api";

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

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return send(res, 405, { error: "Method not allowed." });
  }

  try {
    const response = await api.battle.getBattles({ isActive: true, limit: 25 });
    const battles = Array.isArray(response?.items) ? response.items : [];
    const warIds = [...new Set(battles.map(battle => battle?.war).filter(id => typeof id === "string"))].slice(0, 20);
    const warResults = await Promise.allSettled(warIds.map(warId => api.war.getById({ warId })));
    const wars = new Map();
    warResults.forEach((result, index) => {
      if (result.status === "fulfilled" && result.value) wars.set(warIds[index], result.value);
    });

    const items = battles.map(battle => {
      const war = typeof battle?.war === "string" ? wars.get(battle.war) : null;
      return {
        id: battle?._id ?? null,
        warId: battle?.war ?? null,
        type: battle?.type ?? null,
        isActive: battle?.isActive === true,
        createdAt: battle?.createdAt ?? null,
        currentRound: finite(battle?.currentRound?.number),
        roundsToWin: finite(battle?.roundsToWin),
        attacker: {
          countryId: battle?.attacker?.country ?? null,
          damages: finite(battle?.attacker?.damages),
          hitCount: finite(battle?.attacker?.hitCount),
          wonRounds: finite(battle?.attacker?.wonRoundsCount)
        },
        defender: {
          countryId: battle?.defender?.country ?? null,
          damages: finite(battle?.defender?.damages),
          hitCount: finite(battle?.defender?.hitCount),
          wonRounds: finite(battle?.defender?.wonRoundsCount)
        },
        war: war ? {
          isActive: war.isActive === true,
          createdAt: war.createdAt ?? null,
          attacker: {
            countryId: war.attacker?.country ?? null,
            damages: finite(war.attacker?.damages),
            wonBattles: finite(war.attacker?.wonBattlesCount),
            wonRounds: finite(war.attacker?.wonRoundsCount)
          },
          defender: {
            countryId: war.defender?.country ?? null,
            damages: finite(war.defender?.damages),
            wonBattles: finite(war.defender?.wonBattlesCount),
            wonRounds: finite(war.defender?.wonRoundsCount)
          }
        } : null
      };
    });

    return send(res, 200, { items, fetchedAt: new Date().toISOString() });
  } catch (error) {
    const status = Number(error?.data?.httpStatus ?? error?.cause?.status ?? 502);
    if (status === 429) return send(res, 429, { error: "WarEra API rate limit reached. Please wait and try again." });
    console.error("FORGE war overview failed:", error?.message ?? error);
    return send(res, 502, { error: "WarEra battle data is temporarily unavailable." });
  }
}
