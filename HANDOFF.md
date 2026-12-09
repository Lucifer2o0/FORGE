# Sheikhdom — Project Handoff

Last reviewed: 2026-12-09

## Current brand

- Public site name: **Sheikhdom**.
- Header logo text, browser title, footer copyright, and package name use Sheikhdom.
- Mauritania flag remains the logo mark and favicon.
- GitHub repository slug and Vercel project/hostname remain `FORGE` / `forge` for infrastructure continuity; this does not affect the public-facing brand.  
Repository: https://github.com/Lucifer2o0/FORGE  
Branch: `main`

## Product scope

The six sections are **Combat, Market, Build, Player, War, Analyzer**. The `eco` API route remains the data source for Market. Wallet was explicitly removed at the user's request and must not be reintroduced unless requested.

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
- Browser-tested on the live production site in a narrow/mobile-sized Chromium window: submitted a known battle ID and confirmed Analyzer metrics render, including median hit, highest hit, and weapon breakdown.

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
- Latest production deployment reached `READY` for commit `bc3dc9ed3ad17fe8004ba694cd261fa0289db829`; site: https://forge-blue-three.vercel.app
- Live-tested HTTP 200 responses: home page, `/api/player-search?q=Dog`, `/api/player-profile?id=690d6b03becd7485dbb33b05`, `/api/eco-prices`, `/api/war-overview`, and `/api/combat-details?id=6b185c3d3fd953e2e44cdcfd`.
- Asset API returned 11 CDN images after server-side checks.
- Latest production smoke tests returned HTTP 200 for home, player search, player profile, Eco (24 items), War (country names populated), Combat (country names populated), game assets (11 items), app.js, and styles.css.
- GitHub Actions run `48149710167` passed dependency installation and JavaScript syntax checks for the latest `main` commit.
- GitHub Actions run `48141161435` passed dependency installation and syntax checks before the later War/Combat/Analyzer work. Do not claim that old run validates later commits.
- The latest production deployment `dpl_8zBxk77p6x9aVjAfh2tVw1fDgw5C` was verified `READY` for commit `bc3dc9ed3ad17fe8004ba694cd261fa0289db829`.

## Local development and secrets

- Node.js 20+.
- `npm install`, then `npm run dev`.
- `npm run check` checks JavaScript syntax, including API routes.
- Optionally configure `WARERA_API_KEY` as a Vercel server-side environment variable only.
- Never expose API credentials in `app.js`, HTML, public build variables, or Git.
- Never ask for game passwords.
- Re-check WarEra API terms, documented-procedure restrictions, authentication requirements, and rate limits before adding endpoints.

## Visual browser verification (2026-12-08)

- Opened the live production site in Chromium at a desktop-sized window and a narrow/mobile-sized window.
- Confirmed the five-section navigation remains usable at narrow width, the player lookup form stacks vertically, and the page content fits the narrow layout without an obvious horizontal overflow.
- Navigated to Eco and confirmed the live price list renders with its refresh control and current price rows.
- Navigated to Analyzer, submitted battle `6b185c3d3fd953e2e44cdcfd`, and confirmed the sample analysis metrics render in the browser, including Median Hit, Highest Hit, and Weapon Breakdown.
- Visually confirmed official WarEra artwork (bread, helmet, chest, boots, gloves, pants, and weapon images) loads in the equipment preview.
- This was a browser smoke test using Chromium in a Vercel desktop session, not testing on physical devices or every screen size. Continue broader device/browser coverage if needed.

## Remaining work

1. Consider further Analyzer metrics only when clearly labelled and supported by returned hit records.
2. Keep Wallet out of scope.

## References

- Official API docs: https://api2.warera.io/docs/
- WarEra API client docs: https://wareraprojects.github.io/api-client-py/
- WarEra media CDN: https://media.warera.io/images/itemsv2/


## Latest automated browser regression (2026-12-08)

- Chromium Playwright check against production returned HTTP 200 at both 390×844 (mobile-sized) and 1280×800 (desktop-sized) viewports.
- At both widths, document and body widths matched the viewport exactly (390/390 and 1280/1280), with no horizontal overflow.
- Clicked all five navigation tabs on the 390px viewport; each switched to the expected section heading: Combat Explorer, Eco Overview, Player Profile, War Analysis, and Analyzer Tools.
- Eco loaded all 24 live price rows and its REFRESH control.
- Player search for `Dog` returned five matches and rendered the results.
- Analyzer loaded battle `6b185c3d3fd953e2e44cdcfd`; both sides rendered hit/miss, sample damage, average, hit/critical rates, Median Hit, Highest Hit, and Weapon Breakdown.
- All 11 displayed official WarEra item images loaded successfully from the WarEra CDN (bread, helmet, chest, boots, gloves, pants, gun, rifle, sniper, knife, tank).
- No uncaught page errors or failed HTTP responses were observed during the asset-loading check.
- These are automated Chromium checks at representative viewport sizes, not physical-device testing.



## Visual refresh — camouflage + top navigation (2026-12-08)

- Replaced the fixed left sidebar with a single responsive header containing the FORGE wordmark, five section tabs (Combat, Eco, Player, War, Analyzer), and the WarEra external link.
- Added a restrained blue-grey camouflage-inspired atmosphere using layered CSS gradients and a subtle fabric-like texture. This is an original CSS treatment inspired by the user's reference image; the watermarked stock image itself is not embedded.
- Shifted cards and surfaces to translucent slate/navy glass panels to retain contrast and readability over the textured background.
- Added restrained hover/focus transitions for navigation, cards, buttons, equipment images, and data rows, plus entrance motion and reduced-motion support.
- No section, API behavior, or data source was added or removed. Wallet remains out of scope.
- Pending: verify the new header and CSS in production at desktop/mobile widths after deployment.


## Background refinement (2026-12-08)

- Replaced the earlier camouflage-like blobs with a restrained dark battlefield mood: near-black navy/charcoal base, a faint cool steel-blue atmospheric glow, and barely visible diagonal texture.
- No stock photos, battlefield imagery, weapons, or busy camouflage pattern are used. The background remains secondary to the tools and content.
- Cards and header are more opaque for legibility; the blue/cyan FORGE accents remain.
- This is a CSS-only visual change; navigation, API routes, and section behavior are unchanged.


## War cards redesign (2026-12-09)

- Replaced the active War list's ID-heavy attacker/defender text panels with compact matchup cards.
- Each side now shows the country flag (FlagCDN image generated from the WarEra country ISO-style code) and country name. WarEra's `uk` code is normalized to `gb` for the UK flag; unknown/non-two-letter codes show a short fallback label. No country IDs or battle/war IDs are displayed in the cards.
- Each card shows a restrained battle type/live marker, both flags/names, a split damage bar, compact damage values, and a short round indicator.
- The split bar is calculated from actual API damage values: war aggregate damage when non-zero; otherwise the current battle damage values. The label identifies which source is displayed. If both sources report zero, the card does not invent damage.
- Damage bar widths animate on render and the War view refreshes from the API every 30 seconds while selected; manual refresh remains available.
- The country list/flag mapping is not hardcoded to a small set of nations: any valid two-letter country code returned by WarEra resolves to its corresponding flag image. Country flags are fetched from FlagCDN rather than bundled locally.
- API data checked before implementation included Belgium/France, Morocco/France, Egypt/Iraq, and other current active matchups. In some active battles the API reports zero battle damage while war aggregate damage is available; UI labels this distinction rather than misrepresenting aggregate values as battle-only damage.
- Pending: verify card rendering, flag image loading, auto-refresh, and mobile layout in production after deployment.


### Live verification results (2026-12-09)

- Production deployment for code commit `a5c9f095425367c1f335e5263c77d7654a00b003` reached READY; final documentation commit `19ea972a22d4a53b7e1d3a78c65e2e35e79d0a54` also reached READY.
- Chromium browser checks on production at 390px and 1280px widths both returned HTTP 200 and showed 21 active-war cards.
- All 8 sampled flag images loaded successfully, including Belgium, France, Andorra, Morocco, Trinidad and Tobago, and Portugal.
- All 21 damage bars rendered; no battle/war IDs appeared in visible card text; no horizontal overflow at either width; no uncaught page errors.
- First displayed matchup rendered Belgium vs France with compact WAR DAMAGE values and a 52% / 48% bar.
- Browser checks confirm layout and flag rendering. The 30-second auto-refresh is implemented; its full 30-second refresh cycle was not waited out during this smoke test.


### Market and Build (2026-12-10)
- Navigation label **Eco** is now **Market**; the underlying `/api/eco-prices` endpoint remains unchanged.
- New **Build** section looks up a WarEra username via `/api/player-search`, loads public profile skills, then offers **War** or **Eco** allocation planning.
- `/api/player-profile` now exposes all supported skill levels/total values plus leveling point fields from `user.getUserById`; it does not require an extra undocumented request.
- Planner allocates the account's documented total skill-point budget across the listed skills using a transparent weighted heuristic, and displays current level, suggested level, level cap, and current API total value.
- War weights attack/precision/critical stats and survivability; Eco weights energy, production, entrepreneurship, companies, hunger, and loot chance.
- This is a planning estimate, not an in-game respec, and it does not predict final damage or profit. Current API total values are shown as current values only. Users must confirm allocation and reset availability in WarEra.
- API reference confirms full user profile carries `skills` and `leveling`, with skill levels/total values and `totalSkillPoints`: https://github.com/WarEraProjects/TRPC/blob/main/src/api/Responses.d.ts
