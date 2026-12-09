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

    const rawSkills = user.skills ?? {};
    const numberOrNull = value => typeof value === "number" && Number.isFinite(value) ? value : null;\n    const skills = Object.fromEntries(SKILLS.map(key => {
      const skill = rawSkills[key] ?? {};
      return [key, {
        level: Number.isFinite(Number(skill.level)) ? Number(skill.level) : null,
        total: Number.isFinite(Number(skill.total)) ? Number(skill.total) : null,
        value: Number.isFinite(Number(skill.value)) ? Number(skill.value) : null,
        currentBarValue: Number.isFinite(Number(skill.currentBarValue)) ? Number(skill.currentBarValue) : null,
        hourlyBarRegen: Number.isFinite(Number(skill.hourlyBarRegen)) ? Number(skill.hourlyBarRegen) : null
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
        country: user.country ?? null, region: user.region ?? null, mu: user.mu ?? null,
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
