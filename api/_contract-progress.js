import { cached, mapLimit, MINUTE } from "./_shared.js";

// How far one mercenary contract is, and which player did how much of it.
//
// The game keeps this in mercenaryContract.getContracts, which answers only with an API key. When that gives
// nothing, the same card is worked out from public data (`exact: false`):
//   battleLootSummary: damage of each member in the battle, and the contract money they got. A contract pays
//     only once its damage is done, by each player's part in it, so the money also gives the parts.
//   battleRanking of a round: the member's damage in it with the time of the first and last hit, for players
//     who also fought before the contract. What cannot be told apart is `possible`, never counted as done.
//
// Served by /api/combat-details?view=contract&id=<battle>&contract=<auction> (Vercel caps the number of routes).

const RANKING_STEP = 2 * MINUTE;   // rankings are written every 2 minutes, so a first hit can be that much older
const RANKING_PAGES = 3;           // of 100 players
const ENDED = { completed: "completed", expired: "expired", cancelled: "cancelled", cancelledByAdmin: "cancelled", rolledBackByAdmin: "cancelled" };

const time = value => { const ms = value ? new Date(value).getTime() : NaN; return Number.isFinite(ms) ? ms : null; };
const num = value => (Number.isFinite(Number(value)) ? Number(value) : 0);
const sum = (rows, pick) => rows.reduce((total, row) => total + pick(row), 0);
const list = value => (Array.isArray(value) ? value : Array.isArray(value?.items) ? value.items : []);

// The game writes a won auction once, when it closes: the contract runs from there.
export function startOf(auction) {
  const closed = time(auction.updatedAt), due = time(auction.expiresAt);
  return closed !== null && (due === null || Math.abs(closed - due) < 3 * MINUTE) ? closed : due;
}

// The game's own record of a won auction, or null.
export function findRecord(records, auction) {
  const start = startOf(auction);
  const near = records
    .filter(record => record?.mu === auction.currentWinner && record.forCountry === auction.forCountry && num(record.minimumDamage) === num(auction.minimumDamage))
    .map(record => ({ record, gap: Math.abs(time(record.createdAt) - start) }))
    .sort((a, b) => a.gap - b.gap)[0];
  return near && near.gap < 3 * MINUTE ? near.record : null;
}

export function readRecord(record) {
  return {
    exact: true,
    state: ENDED[record.status] ?? (record.targetReachedAt ? "completed" : "active"),
    damage: Math.max(0, num(record.currentDamages)),
    possible: 0,
    fighters: Object.entries(record.damagesByUser ?? {}).map(([id, damage]) => ({ id, damage: num(damage), possible: 0 }))
  };
}

// contracts: every contract the unit won in this battle, oldest first: [{ id, start, target, payout }].
// fighters: [{ id, total, money, bounty, parts: [{ first, last, damage }] }].
// unitMoney: all war money of the unit here. It also holds what players earned who have left the unit since.
export function estimate(contracts, id, fighters, unitMoney, battleIsActive) {
  const index = contracts.findIndex(contract => contract.id === id), contract = contracts[index], next = contracts[index + 1];
  const seen = sum(fighters, row => row.money);
  const paid = Math.max(seen, unitMoney - sum(fighters, row => row.bounty));
  const before = count => sum(contracts.slice(0, count), row => row.payout), due = before(contracts.length);
  const state = seen >= due / 2 && paid >= due * .995 ? "completed"
    : Math.abs(paid - before(contracts.length - 1)) > contracts.at(-1).payout * .05 ? "unknown"
    : next ? "completed"   // a unit has one contract at a time, so all but the newest one are over and paid
    : battleIsActive ? "active" : "expired";

  // The only contract here, and it paid: the money shows each player's part.
  if (state === "completed" && contracts.length === 1) {
    return { exact: false, state, damage: contract.target, possible: 0, fighters: fighters.filter(row => row.money > 0).map(row => ({ id: row.id, damage: row.money / contract.payout * contract.target, possible: 0 })) };
  }

  const end = next?.start ?? Infinity;
  const rows = fighters.map(row => {
    let damage = 0, possible = 0;
    for (const part of row.parts) {
      if (part.first >= end || part.last < contract.start) continue;
      if (part.first >= contract.start && part.last <= end) damage += part.damage;
      else possible += part.damage;
    }
    return { id: row.id, damage, possible };
  }).filter(row => row.damage + row.possible > 0);
  const damage = Math.min(contract.target, sum(rows, row => row.damage));
  if (state !== "completed") {
    const room = contract.target - damage;
    return { exact: false, state, damage, possible: Math.min(room, sum(rows, row => row.possible)), fighters: rows.map(row => ({ ...row, possible: Math.min(room, row.possible) })) };
  }
  // Done, but other contracts paid the same players: their damage in its time, brought to the contract's size.
  const scale = contract.target / (sum(rows, row => row.damage + row.possible) || 1);
  return { exact: false, state, damage: contract.target, possible: 0, fighters: rows.map(row => ({ id: row.id, damage: (row.damage + row.possible) * Math.min(1, scale), possible: 0 })) };
}

async function roundRows(api, roundId, side) {
  const rows = [];
  let cursor;
  for (let page = 0; page < RANKING_PAGES; page++) {
    const response = await api.battleRanking.getRanking({ roundId, dataType: "damage", type: "user", side, limit: 100, ...(cursor ? { cursor } : {}) });
    rows.push(...list(response));
    cursor = response?.nextCursor;
    if (!cursor) break;
  }
  return new Map(rows.map(row => [row.user, { first: time(row.createdAt) - RANKING_STEP, last: time(row.updatedAt), damage: num(row.value) }]));
}

async function loadEstimate(api, battle, auction, auctions) {
  const unitId = auction.currentWinner, side = auction.forCountrySide === "defender" ? "defender" : "attacker";
  const contracts = auctions.filter(item => item.currentWinner === unitId)
    .map(item => ({ id: item._id, start: startOf(item), target: num(item.minimumDamage), payout: num(item.currentPayout) }))
    .sort((a, b) => a.start - b.start);
  const index = contracts.findIndex(item => item.id === auction._id), { start } = contracts[index], end = contracts[index + 1]?.start ?? Infinity;
  const [unit, unitRows] = await Promise.all([
    cached("muMembers:" + unitId, MINUTE, () => api.mu.getById({ muId: unitId })),
    api.battleRanking.getRanking({ battleId: battle._id, dataType: "money", type: "mu", side, limit: 100 }).then(list)
  ]);
  const members = list(unit?.members).filter(id => typeof id === "string");
  // All at once: they travel as one batch, which WarEra counts as one request.
  let failed = 0;
  const summaries = await Promise.all(members.map(userId => api.battleLootSummary.getByBattleAndUser({ battleId: battle._id, userId }).catch(error => {
    if (Number(error?.data?.httpStatus) !== 404) failed++;   // 404: the player did not fight here
    return null;
  })));
  if (failed) throw new Error(failed + " battle summaries could not be loaded.");

  const fighters = summaries.map((summary, position) => ({
    id: members[position], first: time(summary?.createdAt), total: num(summary?.totalDmg), money: num(summary?.totalMoneyFromContract), bounty: num(summary?.totalMoneyFromBounty)
  })).filter(row => row.total > 0);
  const whole = row => ({ first: row.first ?? 0, last: end === Infinity ? 0 : time(battle.endedAt) ?? Date.now(), damage: row.total });
  const cut = fighters.some(row => row.first < start || end !== Infinity);
  const rounds = cut ? await Promise.all(list(battle.rounds).filter(id => typeof id === "string").map(id => roundRows(api, id, side))) : [];
  for (const row of fighters) {
    if (row.first >= start && end === Infinity) { row.parts = [{ ...whole(row), last: row.first }]; continue; }
    row.parts = rounds.map(round => round.get(row.id)).filter(Boolean).map(part => ({ ...part, first: Math.max(part.first, row.first ?? 0) }));
    // Damage that no round shows yet: a low rank, or hits newer than the last ranking.
    const left = row.total - sum(row.parts, part => part.damage);
    if (left > 0) row.parts.push({ ...whole(row), last: Infinity, damage: left });
  }
  return estimate(contracts, auction._id, fighters, num(unitRows.find(row => row.mu === unitId)?.value), battle.isActive === true);
}

// null when this battle has no such won contract.
export function loadContractProgress(api, battleId, auctionId, getPlayer) {
  return cached("contract:" + battleId + ":" + auctionId, 4000, async () => {
    const [battle, auctions] = await Promise.all([
      api.battle.getById({ battleId }),
      cached("contractsWon:" + battleId, MINUTE / 6, () => api.mercenaryContractAuction.getPaginatedAuctions({ battleId, status: "won", limit: 50 }).then(list))
    ]);
    const auction = auctions.find(item => item._id === auctionId);
    if (!battle || !auction?.currentWinner) return null;

    // Why the numbers are not the game's own, to tell a missing key from a refused one.
    let why = "not listed";
    const records = await api.mercenaryContract.getContracts({ battleId, muId: auction.currentWinner, limit: 50 }).then(list).catch(error => {
      why = process.env.WARERA_API_KEY ? "refused " + (Number(error?.data?.httpStatus) || "") : "no key";
      if (why !== "no key") console.warn("FORGE contract record failed:", error?.message ?? error);
      return [];
    });
    const record = findRecord(records, auction);
    const progress = record ? readRecord(record) : await loadEstimate(api, battle, auction, auctions);

    const fighters = progress.fighters.sort((a, b) => b.damage - a.damage || b.possible - a.possible).slice(0, 50);
    const players = await mapLimit(fighters, 8, row => getPlayer(row.id));
    return {
      ...progress,
      ...(progress.exact ? {} : { why: why.trim() }),
      damage: Math.round(progress.damage),
      possible: Math.round(progress.possible),
      target: num(auction.minimumDamage),
      startedAt: new Date(startOf(auction)).toISOString(),
      battleIsActive: battle.isActive === true,
      fighters: fighters.map((row, index) => ({ ...row, damage: Math.round(row.damage), possible: Math.round(row.possible), username: players[index]?.username ?? null, avatarUrl: players[index]?.avatarUrl ?? null, level: players[index]?.level ?? null, militaryRank: players[index]?.militaryRank ?? null }))
    };
  });
}
