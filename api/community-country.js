import { createAPIClient } from "@wareraprojects/api";
import { getAllCountries, refuse } from "./_shared.js";
import { loadCountry, loadCountryBattles, loadCountryHistory, loadCountryLive, loadCountryPills } from "./_country-stats.js";

const api = createAPIClient({ apiKey: process.env.WARERA_API_KEY, timeoutMs: 20000 });
// The page, and the parts that load after it, each with the seconds its answer stays fresh.
const VIEWS = {
  page: { load: loadCountry, fresh: 300, cost: 1 }, history: { load: loadCountryHistory, fresh: 600, cost: 2 }, battles: { load: loadCountryBattles, fresh: 300, cost: 2 },
  pills: { load: loadCountryPills, fresh: 300, cost: 3 }, live: { load: loadCountryLive, fresh: 8, cost: 1 }, list: { load: () => loadCountryNames(), fresh: 1800, cost: 1 }
};
// Every country by name, for the search in the header.
const loadCountryNames = async () => ({ items: (await getAllCountries(api)).filter(country => country?._id && country.name).map(country => ({ id: country._id, name: country.name, code: country.code ?? null, population: country.currentPopulation ?? null })) });
const refused = (res, status, error) => { res.setHeader("Cache-Control", "no-store"); return res.status(status).json({ error }); };

export default async function handler(req, res) {
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return refused(res, 405, "Method not allowed."); }
  const name = req.query?.view ?? "page", view = typeof name === "string" && Object.hasOwn(VIEWS, name) ? VIEWS[name] : null;
  if (refuse(req, res, { params: ["id", "view", "cursor"], cost: view?.cost ?? 1 })) return;
  const countryId = typeof req.query?.id === "string" ? req.query.id.trim().toLowerCase() : "", cursor = req.query?.cursor;
  if (!view || (name === "list" ? req.query.id !== undefined : !/^[a-f0-9]{24}$/.test(countryId))) return refused(res, 400, "A valid WarEra country ID is required.");
  if (cursor !== undefined && (name !== "pills" || typeof cursor !== "string" || !/^[\w.=-]{1,300}$/.test(cursor))) return refused(res, 400, "Invalid cursor.");
  try {
    const body = await view.load(api, countryId, cursor);
    if (!body) return refused(res, 404, "Country not found.");
    res.setHeader("Cache-Control", "public, s-maxage=" + view.fresh + ", stale-while-revalidate=" + view.fresh * 2);
    return res.status(200).json(body);
  } catch (error) {
    console.error("Community country failed:", name, error?.message ?? error);
    return refused(res, 502, "Country data is temporarily unavailable.");
  }
}
