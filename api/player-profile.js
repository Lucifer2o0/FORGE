import { createAPIClient } from "@wareraprojects/api";

const api = createAPIClient({
  apiKey: process.env.WARERA_API_KEY,
  timeoutMs: 15000
});

const SKILLS = [
  "attack", "precision", "criticalChance", "criticalDamages", "armor", "dodge",
  "health", "hunger", "lootChance", "energy", "entrepreneurship", "production",
  "companies", "management"
];

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed." });
  }

  const userId = typeof req.query?.id === "string" ? req.query.id.trim() : "";
  if (!/^[a-f0-9]{24}$/i.test(userId)) {
    return res.status(400).json({ error: "A valid WarEra player ID is required." });
  }

  try {
    const [user, equipment, config] = await Promise.all([
      api.user.getUserById({ userId }),
      api.inventory.fetchCurrentEquipment({ userId }),
      api.gameConfig.getGameConfig()
    ]);

    if (!user) return res.status(404).json({ error: "Player profile not found." });
    const countryId = typeof user.country === "string" ? user.country : user.country?._id;
    const muId = typeof user.mu === "string" ? user.mu : user.mu?._id;
    const [countryInfo, muInfo] = await Promise.all([
      countryId ? api.country.getCountryById({ countryId }).catch(() => null) : Promise.resolve(user.country && typeof user.country === "object" ? user.country : null),
      muId ? api.mu.getById({ muId }).catch(() => null) : Promise.resolve(user.mu && typeof user.mu === "object" ? user.mu : null)
    ]);

    const rawSkills = user.skills ?? {};
    const numberOrNull = value => typeof value === "number" && Number.isFinite(value) ? value : null;
    const skills = Object.fromEntries(SKILLS.map(key => {
      const skill = rawSkills[key] ?? {};
      return [key, {
        level: numberOrNull(skill.level),
        total: numberOrNull(skill.total),
        value: numberOrNull(skill.value),
        currentBarValue: numberOrNull(skill.currentBarValue),
        hourlyBarRegen: numberOrNull(skill.hourlyBarRegen)
      }];
    }));

    const equipmentEntries = Array.isArray(equipment)
      ? equipment.map(item => [item.slot ?? item.type ?? "item", item])
      : Object.entries(equipment ?? {});
    const equipped = equipmentEntries
      .filter(([, item]) => item && typeof item === "object")
      .map(([slot, item]) => {
        const code = item.code ?? item.itemCode ?? null;
        const itemConfig = config?.items?.[code] ?? {};
        const icon = itemConfig.iconImg;
        return {
          slot, code,
          rarity: item.rarity ?? itemConfig.rarity ?? null,
          iconUrl: typeof icon === "string" && /^https?:\/\//i.test(icon) ? icon : null,
          state: item.state ?? null, maxState: item.maxState ?? null,
          quantity: item.quantity ?? null, skills: item.skills ?? {}
        };
      });

    res.setHeader("Cache-Control", "public, s-maxage=120, stale-while-revalidate=600");
    return res.status(200).json({
      profile: {
        id: user._id, username: user.username, avatarUrl: user.avatarUrl ?? null,
        country: user.country ?? null, countryId: countryId ?? null, countryName: countryInfo?.name ?? null, countryCode: countryInfo?.code ?? null,
        region: user.region ?? null, regionName: user.region?.name ?? user.regionName ?? null,
        mu: user.mu ?? null, muId: muId ?? null, muName: muInfo?.name ?? null, muImage: muInfo?.avatarUrl ?? null,
        isActive: user.isActive ?? null, level: user.leveling?.level ?? null,
        leveling: {
          availableSkillPoints: user.leveling?.availableSkillPoints ?? null,
          spentSkillPoints: user.leveling?.spentSkillPoints ?? null,
          totalSkillPoints: user.leveling?.totalSkillPoints ?? null,
          prestige: user.leveling?.prestige ?? 0
        },
        militaryRank: user.militaryRank ?? null, skills, equipment: equipped
      }
    });
  } catch (error) {
    const status = Number(error?.data?.httpStatus ?? error?.cause?.status ?? 502);
    console.error("Sheikhdom player profile failed:", error?.message ?? error);
    return res.status(status === 404 ? 404 : 502).json({
      error: status === 404 ? "Player profile not found." : "WarEra player profile is temporarily unavailable."
    });
  }
}
