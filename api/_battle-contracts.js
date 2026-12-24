// Mercenary contracts of one battle, with every bid the military units placed.
// Open contracts are read on each call, so a new bid shows up within seconds.
import { cached, getAllCountries, mapLimit, MINUTE } from "./_shared.js";

const LIMIT = 50;
const list = value => (Array.isArray(value?.items) ? value.items : []);
const finite = value => (value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value)) ? Number(value) : null);

function getAuctions(api, battleId, status) {
  return api.mercenaryContractAuction.getPaginatedAuctions({ battleId, status, limit: LIMIT }).then(list);
}

// Name and logo only. They rarely change, so each unit is cached for 30 minutes.
function getUnit(api, muId) {
  return cached("muLite:" + muId, 30 * MINUTE, async () => {
    const unit = await api.mu.getById({ muId });
    return unit ? { name: unit.name ?? null, avatarUrl: unit.avatarUrl ?? null } : null;
  });
}

export async function loadBattleContracts(api, battleId) {
  const active = await getAuctions(api, battleId, "active");
  // Finished contracts only change when an open one closes. The key holds the
  // open ids, so the list is read again as soon as one of them leaves.
  const openKey = active.map(item => item._id).sort().join(",");
  const [ended, countryList] = await Promise.all([
    cached("contractsEnded:" + battleId + ":" + openKey, MINUTE / 3, () => getAuctions(api, battleId, "terminated")),
    getAllCountries(api).catch(() => [])
  ]);

  // One contract can be in both lists when it closes between the two calls.
  const auctions = [...new Map([...active, ...ended].map(item => [item._id, item])).values()];
  const countries = new Map(countryList.map(country => [country?._id, country]));
  const unitIds = [...new Set(auctions.flatMap(item => (item.bids ?? []).map(bid => bid.mu)).filter(id => typeof id === "string"))];
  const unitRows = await mapLimit(unitIds, 8, id => getUnit(api, id));
  const units = {};
  unitRows.forEach((unit, index) => { if (unit) units[unitIds[index]] = unit; });

  return {
    contracts: auctions.map(item => ({
      id: item._id,
      status: item.status ?? null,
      side: item.forCountrySide === "defender" ? "defender" : "attacker",
      countryName: countries.get(item.forCountry)?.name ?? null,
      countryCode: countries.get(item.forCountry)?.code ?? null,
      // Only set when another country pays for the contract.
      payerName: item.country !== item.forCountry ? countries.get(item.country)?.name ?? null : null,
      minimumDamage: finite(item.minimumDamage),
      budget: finite(item.budget),
      payout: finite(item.currentPayout),
      perK: finite(item.currentPerK),
      professionalsOnly: item.professionalsOnly === true,
      createdAt: item.createdAt ?? null,
      expiresAt: item.expiresAt ?? null,
      winnerUnitId: item.status === "won" ? item.currentWinner ?? null : null,
      bids: (item.bids ?? []).map(bid => ({
        unitId: bid.mu ?? null,
        perK: finite(bid.perK),
        payout: finite(bid.payout),
        bidAt: bid.bidAt ?? null
      }))
    })),
    units,
    fetchedAt: new Date().toISOString()
  };
}
