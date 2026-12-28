import { createAPIClient } from "@wareraprojects/api";
import { cached, getAllCountries, getGameConfig, isCronRequest, MINUTE, nextBatch, refuse } from "./_shared.js";
import { checkToken, loadFactories } from "./_factories.js";
import { scanPills } from "./_pill-log.js";
import { loadPlayerStats, loadPlayerWars } from "./_player-stats.js";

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
async function loadCompanies(userId, token) {
  try {
    const [list, config] = await Promise.all([api.company.getCompanies({ userId }), getGameConfig(api)]);
    const ids = (Array.isArray(list) ? list : list?.items ?? [])
      .map(entry => typeof entry === "string" ? entry : entry?._id)
      .filter(id => typeof id === "string" && /^[a-f0-9]{24}$/i.test(id))
      .slice(0, 30);
    // Workers: the game shares employees (production points and wage per hour, companyDisabled) only with the
    // owner's own API token. The player can send it (x-warera-token); it is used for this request only, never
    // stored or logged, and only employees owned by this player count.
    const num = v => typeof v === "number" && Number.isFinite(v) ? v : null;
    const own = token ? createAPIClient({ apiKey: token, timeoutMs: 15000 }) : null;
    let tokenError = null;
    await nextBatch();
    const [rows, staffAll, workStats] = await Promise.all([
      Promise.all(ids.map(companyId => api.company.getById({ companyId }).catch(() => null))),
      own ? own.employee.getMyEmployees().catch(error => { tokenError = Number(error?.data?.httpStatus ?? error?.cause?.status) === 401 ? "rejected" : "unavailable"; return null; }) : Promise.resolve(null),
      own ? own.work.getStatsByUserId({ userId, days: 7 }).catch(() => null) : Promise.resolve(null)
    ]);
    const staffList = Array.isArray(staffAll) ? staffAll : Array.isArray(staffAll?.items) ? staffAll.items : null;
    const mine = staffList ? staffList.filter(e => e && (typeof e.owner === "string" ? e.owner : e.owner?._id) === userId) : null;
    if (staffList && staffList.length && !mine.length) tokenError = "other-player";
    const companies = rows.map(c => {
      if (!c) return null;
      const list = mine && !tokenError ? mine.filter(e => (typeof e.company === "string" ? e.company : e.company?._id) === c._id) : null;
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
    return { companies, workHistory: tokenError ? null : history, workers: token ? (tokenError || (mine ? "ok" : "unavailable")) : null, production: { engineDaily, goods } };
  } catch (error) {
    console.warn("Player companies unavailable:", error?.message ?? error);
    return { companies: null };
  }
}

async function loadProfile(userId, withCompanies, token) {
  await nextBatch();
  // Companies are only loaded when asked for (?companies=1, the gear planner's daily income).
  // Started with the rest, so both steps share their requests.
  const companiesPromise = withCompanies ? loadCompanies(userId, token) : Promise.resolve(null);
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

  if (!user) return null;
  const countryId = typeof user.country === "string" ? user.country : user.country?._id;
  const muId = typeof user.mu === "string" ? user.mu : user.mu?._id;
  await nextBatch();
  const [countryInfo, muInfo, memberRows] = await Promise.all([
    countryId ? getAllCountries(api).then(list => list.find(country => country?._id === countryId) ?? null).catch(() => null) : Promise.resolve(user.country && typeof user.country === "object" ? user.country : null),
    muId ? cached("mu:" + muId, 30 * MINUTE, () => api.mu.getById({ muId })).catch(() => null) : Promise.resolve(user.mu && typeof user.mu === "object" ? user.mu : null),
    muId ? cached("muMembers:" + muId, 5 * MINUTE, () => api.muMember.getByMu({ muId })).catch(() => []) : Promise.resolve([])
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
      // Levels bought with mastery points (one point per player level past 50); "value" already includes them.
      mastery: numberOrNull(skill.mastery),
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

  return {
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
  };
}

function readToken(req) {
  const raw = req.headers?.["x-warera-token"];
  return typeof raw === "string" && /^[\w.\-]{10,400}$/.test(raw.trim()) ? raw.trim() : null;
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed." });
  }
  if (refuse(req, res, { params: ["id", "companies", "view", "t", "cursor"], cost: 3 })) return;

  if (req.query?.view === "token") {
    res.setHeader("Cache-Control", "private, no-store");
    return res.status(200).json(await checkToken(api, readToken(req)));
  }

  // Vercel Cron, three times a day.
  if (req.query?.view === "pill-scan") {
    res.setHeader("Cache-Control", "no-store");
    if (!isCronRequest(req)) return res.status(401).json({ error: "Unauthorized." });
    try {
      const scan = await scanPills();
      console.log("Pill scan:", JSON.stringify(scan));
      return res.status(scan.failed ? 500 : 200).json(scan);
    } catch (error) {
      console.error("Pill scan failed:", error?.message ?? error);
      return res.status(502).json({ error: "The pill scan failed." });
    }
  }

  const userId = typeof req.query?.id === "string" ? req.query.id.trim().toLowerCase() : "";
  if (!/^[a-f0-9]{24}$/i.test(userId)) {
    return res.status(400).json({ error: "A valid WarEra player ID is required." });
  }

  // A reply built with the player's own token is private to them, and so is any
  // reply to a URL marked t=1 (the page adds it when it sends a token): never
  // cache those. Vary on every reply keeps the two kinds apart in the CDN.
  const rawToken = req.headers?.["x-warera-token"];
  const token = readToken(req);
  const withCompanies = req.query?.companies === "1";
  const factories = req.query?.view === "factories";
  const isPrivate = Boolean(rawToken) || req.query?.t !== undefined;
  res.setHeader("Vary", "x-warera-token");

  try {
    // The parts of the player's page that load after it.
    if (req.query?.view === "stats" || req.query?.view === "wars") {
      const wars = req.query.view === "wars", cursor = req.query.cursor;
      if (cursor !== undefined && (typeof cursor !== "string" || !/^[\w:.\-+=]{1,200}$/.test(cursor))) return res.status(400).json({ error: "Invalid cursor." });
      const body = wars
        ? await cached("wars:" + userId + ":" + (cursor ?? ""), 5 * MINUTE, () => loadPlayerWars(api, userId, cursor))
        : await cached("stats:" + userId, MINUTE, () => loadPlayerStats(api, userId));
      if (!body) return res.status(404).json({ error: "Player profile not found." });
      res.setHeader("Cache-Control", wars ? "public, s-maxage=300, stale-while-revalidate=600" : "public, s-maxage=60, stale-while-revalidate=120");
      return res.status(200).json(body);
    }
    if (factories) {
      const body = token
        ? await loadFactories(api, userId, token)
        : await cached("factories:" + userId, MINUTE, () => loadFactories(api, userId, null));
      if (!body) return res.status(404).json({ error: "Player profile not found." });
      res.setHeader("Cache-Control", isPrivate ? "private, no-store" : "public, s-maxage=60, stale-while-revalidate=300");
      return res.status(200).json(body);
    }
    const body = token
      ? await loadProfile(userId, withCompanies, token)
      : await cached("profile:" + userId + ":" + withCompanies, MINUTE, () => loadProfile(userId, withCompanies, null));
    if (!body) return res.status(404).json({ error: "Player profile not found." });
    res.setHeader("Cache-Control", isPrivate ? "private, no-store" : "public, s-maxage=300, stale-while-revalidate=600");
    return res.status(200).json(body);
  } catch (error) {
    const status = Number(error?.data?.httpStatus ?? error?.cause?.status ?? 502);
    console.error("Sheikhdom player profile failed:", error?.message ?? error);
    return res.status(status === 404 ? 404 : 502).json({
      error: status === 404 ? "Player profile not found." : "WarEra player profile is temporarily unavailable."
    });
  }
}
