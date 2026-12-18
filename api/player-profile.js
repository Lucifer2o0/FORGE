import { createAPIClient } from "@wareraprojects/api";
import { getGameConfig } from "./_shared.js";

const api = createAPIClient({
  apiKey: process.env.WARERA_API_KEY,
  timeoutMs: 15000
});

const SKILLS = [
  "attack", "precision", "criticalChance", "criticalDamages", "armor", "dodge",
  "health", "hunger", "lootChance", "energy", "production",
  "companies", "management"
];

// The player's companies with their automated-engine level, plus what the engine and each good need, from the
// game config: an engine makes dailyProd production points a day (24 per level), a good takes productionPoints
// per unit and consumes productionNeeds.
async function loadCompanies(userId, config) {
  try {
    const list = await api.company.getCompanies({ userId });
    const ids = (Array.isArray(list) ? list : list?.items ?? [])
      .map(entry => typeof entry === "string" ? entry : entry?._id)
      .filter(id => typeof id === "string" && /^[a-f0-9]{24}$/i.test(id))
      .slice(0, 30);
    // Workers: each employee's estimate (production points and wage per hour) needs the site's API key; when the
    // game refuses, workers stay null and the planner says so instead of guessing.
    const num = v => typeof v === "number" && Number.isFinite(v) ? v : null;
    const [rows, staff, workStats] = await Promise.all([
      Promise.all(ids.map(companyId => api.company.getById({ companyId }).catch(() => null))),
      Promise.all(ids.map(companyId => api.employee.getCompanyEmployees({ companyId }).catch(() => null))),
      api.work.getStatsByUserId({ userId, days: 7 }).catch(() => null)
    ]);
    const companies = rows.map((c, i) => {
      if (!c) return null;
      const list = Array.isArray(staff[i]) ? staff[i] : Array.isArray(staff[i]?.items) ? staff[i].items : null;
      const workers = list ? {
        count: list.length,
        ppPerHour: list.reduce((sum, e) => sum + (num(e?.estimate?.production) ?? 0), 0),
        wagePerHour: list.reduce((sum, e) => sum + (num(e?.estimate?.wage) ?? num(e?.wage) ?? 0), 0),
        disabled: list.some(e => e?.companyDisabled === true)
      } : null;
      return {
        id: c._id, name: typeof c.name === "string" ? c.name.slice(0, 60) : "", itemCode: c.itemCode ?? null,
        engineLevel: Number(c.activeUpgradeLevels?.automatedEngine) || 0, isFull: c.isFull === true,
        disabled: c.disabled === true || c.isDisabled === true || workers?.disabled === true, workers
      };
    }).filter(Boolean);
    // Daily production history (what the game actually logged: engine, own work, employees, wages), last 7 days.
    const history = (Array.isArray(workStats) ? workStats : Array.isArray(workStats?.items) ? workStats.items : null)
      ?.map(d => ({ day: d.dailyDate ?? null, total: num(d.total), engine: num(d.automatedEngine), selfWork: num(d.selfWork), employees: num(d.employeeProd), wage: num(d.wage) })) ?? null;
    const engineDaily = {};
    for (const [level, row] of Object.entries(config?.upgradesConfig?.automatedEngine?.levels ?? {})) {
      const daily = Number(row?.stats?.dailyProd);
      if (Number.isFinite(daily)) engineDaily[level] = daily;
    }
    const goods = {};
    for (const [code, item] of Object.entries(config?.items ?? {})) {
      const pp = Number(item?.productionPoints);
      if (Number.isFinite(pp) && pp > 0) goods[code] = { pp, needs: item.productionNeeds && typeof item.productionNeeds === "object" ? item.productionNeeds : null };
    }
    return { companies, workHistory: history, production: { engineDaily, goods } };
  } catch (error) {
    console.warn("Player companies unavailable:", error?.message ?? error);
    return { companies: null };
  }
}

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
    const [user, equipment, config, weeklyHistory, monthlyHistory] = await Promise.all([
      api.user.getUserById({ userId }),
      api.inventory.fetchCurrentEquipment({ userId }),
      getGameConfig(api),
      typeof api.rankingSnapshot?.getHistory === "function"
        ? api.rankingSnapshot.getHistory({ entityId: userId, rankingType: "userDamages", range: "7d" }).catch(() => null)
        : Promise.resolve(null),
      typeof api.rankingSnapshot?.getHistory === "function"
        ? api.rankingSnapshot.getHistory({ entityId: userId, rankingType: "userDamages", range: "30d" }).catch(() => null)
        : Promise.resolve(null)
    ]);

    if (!user) return res.status(404).json({ error: "Player profile not found." });
    // Companies are only loaded when asked for (?companies=1, the gear planner's daily income).
    const companiesPromise = req.query?.companies === "1" ? loadCompanies(userId, config) : Promise.resolve(null);
    const countryId = typeof user.country === "string" ? user.country : user.country?._id;
    const muId = typeof user.mu === "string" ? user.mu : user.mu?._id;
    const [countryInfo, muInfo, memberRows] = await Promise.all([
      countryId ? api.country.getCountryById({ countryId }).catch(() => null) : Promise.resolve(user.country && typeof user.country === "object" ? user.country : null),
      muId ? api.mu.getById({ muId }).catch(() => null) : Promise.resolve(user.mu && typeof user.mu === "object" ? user.mu : null),
      muId ? api.muMember.getByMu({ muId }).catch(() => []) : Promise.resolve([])
    ]);
    const memberList = Array.isArray(memberRows) ? memberRows : Array.isArray(memberRows?.items) ? memberRows.items : [];
    const memberStats = memberList.find(row => (typeof row?.user === "string" ? row.user : row?.user?._id) === userId) ?? null;

    const numberOrNull = value => typeof value === "number" && Number.isFinite(value) ? value : null;
    const damageDelta = history => {
      const rows = Array.isArray(history) ? history : Array.isArray(history?.items) ? history.items : [];
      const values = rows.map(row => numberOrNull(row?.value)).filter(value => value !== null);
      return values.length >= 2 ? Math.max(0, values[values.length - 1] - values[0]) : null;
    };
    const weeklyDamage = numberOrNull(memberStats?.weeklyDamagesCount) ?? damageDelta(weeklyHistory);
    const monthlyDamage = numberOrNull(memberStats?.monthlyDamagesCount) ?? damageDelta(monthlyHistory);
    const lastActivityAt = user.dates?.lastActiveAt ?? user.dates?.lastActivityAt ?? user.lastActiveAt ?? null;
    const rawSkills = user.skills ?? {};
    const skills = Object.fromEntries(SKILLS.map(key => {
      const skill = rawSkills[key] ?? {};
      return [key, {
        level: numberOrNull(skill.level),
        total: numberOrNull(skill.total),
        value: numberOrNull(skill.value),
        currentBarValue: numberOrNull(skill.currentBarValue),
        hourlyBarRegen: numberOrNull(skill.hourlyBarRegen),
        // Breakdown of "total". WarEra's total already includes worn gear, overflow,
        // military rank, ammo and pill effects, so calculators need the parts.
        weapon: numberOrNull(skill.weapon),
        equipment: numberOrNull(skill.equipment),
        overflow: numberOrNull(skill.overflow),
        limited: numberOrNull(skill.limited),
        strategic: numberOrNull(skill.strategic),
        prestige: numberOrNull(skill.prestige),
        ammoPercent: numberOrNull(skill.ammoPercent),
        buffsPercent: numberOrNull(skill.buffsPercent),
        debuffsPercent: numberOrNull(skill.debuffsPercent),
        militaryRankPercent: numberOrNull(skill.militaryRankPercent),
        totalAfterSoftCap: numberOrNull(skill.totalAfterSoftCap)
      }];
    }));

    // Official per-level costs, values and unlock levels from the game config,
    // so the Build planner prices skills exactly like the game does.
    const skillConfig = Object.fromEntries(SKILLS.map(key => {
      const levels = config?.skills?.[key]?.levels;
      if (!levels || typeof levels !== "object") return [key, null];
      const steps = Object.keys(levels).map(Number).filter(Number.isInteger).sort((a, b) => a - b);
      if (!steps.length || steps[0] !== 0) return [key, null];
      return [key, {
        maxLevel: steps[steps.length - 1],
        totalCost: steps.map(n => numberOrNull(levels[n]?.totalCost)),
        value: steps.map(n => numberOrNull(levels[n]?.value)),
        unlockAtLevel: steps.map(n => numberOrNull(levels[n]?.unlockAtLevel)),
        softCap: numberOrNull(config.skills[key].softCap)
      }];
    }).filter(([, v]) => v));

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
        isActive: user.isActive ?? null, lastActivityAt,
        activityLabel: user.isActive === true ? "Active recently" : user.isActive === false ? "Inactive" : "Unknown",
        damageHistory: {
          weekly: weeklyDamage,
          monthly: monthlyDamage,
          weeklyPoints: Array.isArray(weeklyHistory) ? weeklyHistory : Array.isArray(weeklyHistory?.items) ? weeklyHistory.items : [],
          monthlyPoints: Array.isArray(monthlyHistory) ? monthlyHistory : Array.isArray(monthlyHistory?.items) ? monthlyHistory.items : []
        },
        level: user.leveling?.level ?? null,
        leveling: {
          availableSkillPoints: user.leveling?.availableSkillPoints ?? null,
          spentSkillPoints: user.leveling?.spentSkillPoints ?? null,
          totalSkillPoints: user.leveling?.totalSkillPoints ?? null,
          prestige: user.leveling?.prestige ?? 0
        },
        militaryRank: user.militaryRank ?? null,
        rankBonusPercent: numberOrNull(rawSkills.attack?.militaryRankPercent),
        skills, skillConfig, equipment: equipped,
        ...(await companiesPromise ?? {})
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
