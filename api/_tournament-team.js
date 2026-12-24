// Tournament battles are fought between teams, not countries. A team is one or
// more military units, countries or players, depending on the tournament.
import { cached, getAllCountries, MINUTE } from "./_shared.js";

const KEEP = 30 * MINUTE;
const text = value => (typeof value === "string" && value ? value : null);

// Name and logo only. They rarely change, so each unit is cached for 30 minutes.
export function getUnit(api, muId) {
  return cached("muLite:" + muId, KEEP, async () => {
    const unit = await api.mu.getById({ muId });
    return unit ? { name: unit.name ?? null, avatarUrl: unit.avatarUrl ?? null } : null;
  });
}

// Name and picture of a team, in the fields that the pages read for a country.
// The first member stands for the team.
function getTeam(api, teamId) {
  return cached("tournamentTeam:" + teamId, KEEP, async () => {
    const team = await api.tournamentTeam.getById({ tournamentTeamId: teamId });
    const [units, countries, users] = [team?.mus, team?.countries, team?.users].map(list => (Array.isArray(list) ? list : []));
    const more = units.length + countries.length + users.length - 1;
    let face = null;
    if (units.length) {
      const unit = await getUnit(api, units[0]);
      face = { name: unit?.name, avatarUrl: unit?.avatarUrl };
    } else if (countries.length) {
      const country = (await getAllCountries(api)).find(item => item?._id === countries[0]);
      face = { name: country?.name, code: country?.code };
    } else if (users.length) {
      const user = await api.user.getUserLite({ userId: users[0] });
      face = { name: user?.username, avatarUrl: user?.avatarUrl };
    }
    const name = text(face?.name) ?? (Number.isFinite(team?.number) ? "Team " + team.number : null);
    return {
      countryName: name && more > 0 ? name + " +" + more : name,
      countryCode: text(face?.code),
      avatarUrl: text(face?.avatarUrl)
    };
  });
}

// Fields to lay over one side of a battle. Empty for a normal battle, and when
// the team did not load.
export async function getTeamFields(api, side) {
  const teamId = text(side?.tournamentTeam);
  return teamId ? getTeam(api, teamId).catch(() => ({})) : {};
}

// Name of the tournament and the stage that this battle belongs to.
export async function getTournament(api, battle) {
  const tournamentId = text(battle?.tournament);
  if (!tournamentId) return null;
  const tournament = await cached("tournament:" + tournamentId, KEEP, async () => {
    const value = await api.tournament.getById({ tournamentId });
    return { name: value?.name ?? null, rounds: value?.roundsCount ?? null };
  });
  return { ...tournament, round: battle.tournamentRoundNumber ?? null };
}
