# FORGE — Project Handoff

Last reviewed: 2026-12-08  
Repository: https://github.com/Lucifer2o0/FORGE  
Branch: `main`

## Product scope

The five sections are **Combat, Eco, Player, War, Analyzer**. Wallet was explicitly removed at the user's request and must not be reintroduced unless requested.

Design: responsive dark navy / neon blue toolkit, concise information, no fake game imagery.

## Repository structure

- `index.html` — page structure and five-section navigation.
- `styles.css` — responsive dark interface and module styling.
- `app.js` — navigation, search, War/Combat/Analyzer rendering, and game-asset catalog.
- `api/player-search.js` — public player search.
- `api/player-profile.js` — public player profile, skills, and current equipment.
- `api/eco-prices.js` — market prices from `itemTrading.getPrices`.
- `api/war-overview.js` — active battles and linked war summaries.
- `api/combat-details.js` — battle, current round, and recent hit records.
- `api/game-assets.js` — verified official WarEra item artwork URLs.
- `package.json` — dependencies, local dev, and syntax-check script.
- `vercel.json` — security headers; Vercel selects its default Node runtime.
- `.github/workflows/ci.yml` — dependency installation and JavaScript syntax checks.
- `README.md` — setup and product overview.

## Implemented functionality

### Player
- `GET /api/player-search?q=<username>` uses `search.searchUsers({ searchText })` then `user.getUserLite({ userId })`.
- Returns up to five public matches.
- `GET /api/player-profile?id=<userId>` uses `user.getUserById`, `inventory.fetchCurrentEquipment`, and `gameConfig.getGameConfig`.
- Equipment normalization accepts slot-keyed objects or arrays.
- Some profiles may return an empty equipment list; do not fabricate gear.

### Eco
- `GET /api/eco-prices` calls `itemTrading.getPrices({})`.
- Only documented item keys are returned, with numeric prices and a fetched timestamp.
- Live-tested successfully.

### War
- `GET /api/war-overview` calls `battle.getBattles({ isActive: true, limit: 25 })` and `war.getById({ warId })`.
- Returns active battle IDs, war IDs, current round, attacker/defender country IDs and official names/codes (from `country.getAllCountries`), damage, hit counts, rounds won, and available war-level totals.
- Frontend supports refresh and opens a selected battle in Combat.
- Country lookup uses documented `country.getAllCountries()` and is cached by the route's response cache. If the country lookup is temporarily unavailable, the UI safely falls back to the country ID.

### Combat
- `GET /api/combat-details?id=<24-char-battle-id>` validates the ID and calls `battle.getById`, `battle.getLiveBattleData`, `round.getById`, and `round.getLastHits`.
- Resolves attacker/defender country names through documented `country.getCountryById({ countryId })`; returns battle totals, current-round points/damage/tick timing, and up to 30 recent hits per side.
- Hit records include damage, critical/miss state, weapon/ammo code, player ID, and available weapon stats.
- The War section links directly into Combat.
- Live-tested successfully against an active WarEra battle.
- This is a data explorer, not a damage prediction model. Do not add combat formulas unless verified by authoritative game documentation or measured API output.

### Analyzer
- Reuses the verified Combat response for a battle ID.
- Calculates landed hits, misses, sample damage, average landed-hit damage, hit rate, critical hits, and critical rate per side.
- Every metric is labelled as a sample of the latest returned records (up to 30 per side), not full-round or lifetime totals.
- Includes median and highest landed hit plus a per-weapon breakdown of recorded/landed/missed hits, sample damage, and critical hits. Missing damage values are excluded from damage averages/median rather than treated as zero.
- Production JS smoke test confirmed the median/highest/weapon breakdown/damage-record metric code is present.
- Frontend code is included in the deployed app; perform a browser-level interaction check when convenient.

### Official game artwork
- WarEra `gameConfig.getGameConfig` returns 98 item records. For some equipment, `iconImg` contains filenames such as `helmet.webp`, not complete URLs.
- The asset route maps known filenames to the WarEra CDN under `https://media.warera.io/images/itemsv2/`.
- Equipment/consumable paths are derived from the returned filename; known weapon codes are allowlisted separately.
- The route performs server-side HEAD checks and returns only images that respond successfully. The live asset check returned 11 items: bread, helmet, chest, boots, gloves, pants, gun, rifle, sniper, knife, tank.
- The frontend builds the asset grid from the verified response. If a CDN image fails to load in the browser, its card is removed; no generic/fake replacement is used.

## Deployment and live checks

- Vercel project: `forge`, team: `FORGE`, repository: `Lucifer2o0/FORGE`, production branch: `main`.
- Vercel is connected to GitHub and deploys pushes from `main`.
- Fixed the original invalid runtime override by removing `nodejs22.x` from `vercel.json`; Vercel now uses its default Node runtime.
- Latest production deployment reached `READY` for commit `ade18644e452d0442eae91968ff63d6759e59376`; site: https://forge-blue-three.vercel.app
- Live-tested HTTP 200 responses: home page, `/api/player-search?q=Dog`, `/api/player-profile?id=690d6b03becd7485dbb33b05`, `/api/eco-prices`, `/api/war-overview`, and `/api/combat-details?id=6b185c3d3fd953e2e44cdcfd`.
- Asset API returned 11 CDN images after server-side checks.
- Latest production smoke tests returned HTTP 200 for home, player search, player profile, Eco (24 items), War (country names populated), Combat (country names populated), game assets (11 items), app.js, and styles.css.
- GitHub Actions run `48149303791` passed dependency installation and JavaScript syntax checks for the country/Analyzer update.
- GitHub Actions run `48141161435` passed dependency installation and syntax checks before the later War/Combat/Analyzer work. Do not claim that old run validates later commits.
- The latest Vercel deployment should be checked after any further commits; do not claim a build is READY until Vercel reports `READY`.

## Local development and secrets

- Node.js 20+.
- `npm install`, then `npm run dev`.
- `npm run check` checks JavaScript syntax, including API routes.
- Optionally configure `WARERA_API_KEY` as a Vercel server-side environment variable only.
- Never expose API credentials in `app.js`, HTML, public build variables, or Git.
- Never ask for game passwords.
- Re-check WarEra API terms, documented-procedure restrictions, authentication requirements, and rate limits before adding endpoints.

## Remaining work

1. Complete visual browser testing on representative desktop and mobile viewports; responsive CSS was refined, but no real-device/browser screenshots were captured.
2. Verify the 11 official image assets render visually in a real browser; the API/CDN checks pass, but pixel-level browser rendering was not inspected.
4. Consider further Analyzer metrics only when clearly labelled and supported by returned hit records.
5. Keep Wallet out of scope.

## References

- Official API docs: https://api2.warera.io/docs/
- WarEra API client docs: https://wareraprojects.github.io/api-client-py/
- WarEra media CDN: https://media.warera.io/images/itemsv2/
