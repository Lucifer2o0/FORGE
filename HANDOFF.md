# FORGE — Project Handoff

Last reviewed: 2026-12-08
Repository: https://github.com/Lucifer2o0/FORGE
Branch: `main`

## Verified repository state

The root currently contains:
- `index.html` — static page structure and five navigation tabs.
- `styles.css` — responsive dark navy / neon blue styling, including player result cards.
- `app.js` — tab switching and player-search UI rendering.
- `README.md` — project status and setup instructions.
- `HANDOFF.md` — this handoff record.
- `package.json` — Node 20+ project configuration and WarEra API SDK dependency.
- `api/player-search.js` — Vercel-compatible serverless player lookup handler.
- `api/game-assets.js` — Vercel-compatible handler for official `gameConfig.getGameConfig` item icon URLs.
- `api/eco-prices.js` — Vercel-compatible handler for current market prices from `itemTrading.getPrices`.
- `api/war-overview.js` — Vercel-compatible handler for active battles and linked war summaries from `battle.getBattles` and `war.getById`.
- `api/combat-details.js` — Vercel-compatible handler for a battle, live round summary, and latest hit records using `battle.getById`, `battle.getLiveBattleData`, `round.getById`, and `round.getLastHits`.
- `api/player-profile.js` — Vercel-compatible handler for a selected public player profile and equipped gear.
- `.github/workflows/ci.yml` — installs dependencies and checks JavaScript syntax on pushes/PRs to `main`.
- `vercel.json` — Vercel default Node.js function runtime and baseline security headers.
- `.gitignore` — excludes local dependencies, Vercel metadata, and environment files.

The current UI sections are Combat, Eco, Player, War, and Analyzer.

## Current implementation limits

- A Vercel-compatible Node serverless route now exists at `api/player-search.js`. It uses `@wareraprojects/api@0.5.0`, calls `search.searchUsers({ searchText })`, then `user.getUserLite({ userId })` for up to five matches. The frontend renders returned player cards. This code is committed but not yet deployed or live-tested; the repository itself cannot prove the host/runtime is configured.
- Equipment preview now requests selected item `iconImg` values from the documented `gameConfig.getGameConfig` response and displays only safe HTTP(S)/root-relative image URLs. This is code committed but not yet deployed or live-tested. The current selected preview slots are helmet1, chest1, pants1, gloves1, boots1 and bread. Weapon art is still unresolved because the SDK schema exposes `IconComponent` metadata for weapon types rather than a direct `iconImg` field.
- Eco now has a live market-prices integration path through `itemTrading.getPrices`; prices are cached briefly and rendered as a compact list. This is committed but still requires deployment and live verification.
- Combat's battle/round explorer is implemented. Analyzer now calculates sample-based hit metrics from the same verified hit records. A predictive damage optimizer is intentionally not claimed because no verified formula has been added. Wallet was removed from scope at the user's request. War overview is implemented and live-tested.
- The repository now contains a static frontend plus a Vercel-compatible serverless endpoint. It still needs deployment and live testing before the lookup can be called operational.

## API research and implementation notes

Official API documentation URL: https://api2.warera.io/docs/
The official docs list procedures; the WarEraProjects SDK provides typed procedure definitions and request handling. The current implementation uses the documented `gameConfig.getGameConfig` route for game assets. Player search uses the SDK's `search.searchUsers` procedure, which is confirmed in the SDK's own integration tests, and `user.getUserLite` for the profile data.

A community-maintained documentation project describes the API as tRPC at `https://api2.warera.io/trpc/`, with GET requests and optional JSON input; it explicitly warns that its documentation is unofficial and may be incomplete/out of date:
https://github.com/majimawrks/warera-api-docs

Additional cross-checks from the WarEra API Client reference (community-maintained, not official):
- `user.getUserById` requires a user ID; the Python wrapper documents `get_by_id(user_id)`.
- `user.getUserLite` is a lightweight profile-by-ID procedure; it is not, by itself, a username search.
- `inventory.fetchCurrentEquipment` is documented as returning equipped items by slot, with fields such as item name/code, rarity, type, stats, and durability/state.
- The Node SDK repository documents a current rate limit of 100 requests/minute anonymously and 500 with a key (measured November 2026); the SDK adapts to server rate-limit headers. Treat upstream limits as subject to change.
- The SDK repository notes the game's ToS (effective 2026-09-28) limits use to documented API procedures unless written permission exists, and records the developer's clarification that procedures responding to an API key without a player session may be used. Re-check the current terms and access requirements before public release.
- Keep any API key server-side. Never put it in frontend code or public build variables.

Useful references: https://wareraprojects.github.io/api-client-py/reference/resource-user/ ; https://wareraprojects.github.io/api-client-py/reference/resource-inventory/ ; https://wareraprojects.github.io/api-client-py/faq/ .

A current API index surfaced these potentially relevant procedure names (verify directly against official docs and live responses before implementation):
- Player: `user.getUserLite`, `user.getUserById`, `search.searchAnything`
- Combat/war: `battle.getById`, `battle.getLiveBattleData`, `battle.getBattles`, `battleRanking.getRanking`, `battleLootSummary.getByBattleAndUser`
- Economy: `itemTrading.getPrices`, `tradingOrder.getTopOrders`, `workOffer.getWorkOffersPaginated`
- Wallet/history: `transaction.getPaginatedTransactions`
- Equipment: `inventory.fetchCurrentEquipment`, `upgrade.getUpgradeByTypeAndEntity`

Endpoint names above are discovery leads, not a guarantee of public access, exact parameters, response fields, or suitability. Confirm authentication, rate limits, CORS, terms, and schemas before coding. Never request a player's game password. Never put a private API key in browser code or a public `VITE_` variable.

## Player profile implementation

- Added `api/player-profile.js` using `user.getUserById`, `inventory.fetchCurrentEquipment`, and `gameConfig.getGameConfig`.
- Clicking VIEW PROFILE on a search result requests the full public profile and equipment, then renders selected skill totals and equipped gear with rarity/condition when returned.
- The inventory reference confirms the equipped-items procedure and fields such as slot, item code, state, max state and skill bonuses: https://wareraprojects.github.io/api-client-py/reference/resource-inventory/.
- Not deployed or live-tested yet.

## Game asset implementation

- Added `api/game-assets.js`, which calls the documented `gameConfig.getGameConfig` procedure and extracts `iconImg` for selected gear/item codes.
- Updated the equipment preview in `index.html` to six real item slots and `app.js` to load icons from `/api/game-assets` safely.
- The SDK schema confirms `iconImg` fields for some equipment types. Weapon types currently expose `IconComponent` metadata instead, so weapon art is intentionally not guessed or fabricated.
- Profile equipment normalization accepts either the raw slot-keyed tRPC object or a list form, and maps `itemCode` as a fallback for item identity. Search success responses are CDN-cached briefly to reduce repeat upstream requests.
- Asset source: WarEra game configuration API; the client SDK response schema includes item icon URLs. See `https://wareraprojects.github.io/api-client-py/reference/resource-game_config/`.

## Local development and deployment

- Run `npm run check` for JavaScript syntax checks.
- GitHub Actions now runs dependency installation and syntax checks on pushes and pull requests to `main`.
- Vercel uses its default Node.js function runtime and the config sets baseline response security headers.

- Node.js 20+ is required by the current Vercel CLI.
- Run `npm install`, then `npm run dev`.
- Deploy through Vercel for the included serverless functions. GitHub Pages alone cannot execute the `api/` routes.
- `vercel@68.7.0` is pinned in `package.json` as of this review.

## Player lookup implementation

Files added/changed in the latest implementation:
- `package.json` — pins `@wareraprojects/api@0.5.0` and includes Vercel CLI for local development.
- `api/player-search.js` — serverless GET handler; validates query length, limits results to five unique IDs, fetches lite profiles, and returns only selected public fields.
- `app.js` — renders player search results and Eco market prices using DOM text nodes (no raw API HTML injection).
- `styles.css` — styles responsive player result cards.

Deployment requirements:
1. Deploy the repository to Vercel with the project root as the site root.
2. Optionally add `WARERA_API_KEY` as a Vercel server-side environment variable. Never expose it in frontend code. Anonymous API use is possible but more tightly rate-limited.
3. Test `/api/player-search?q=Dog` on the deployed domain and confirm search results and player cards. No live request has been run from this coding environment.
4. The API SDK repository says the game's Terms of Service effective 2026-09-28 restrict procedures to documented endpoints unless the developer has given written permission; it also records the developer's clarification that procedures accepting an API key without a player session may be used. Re-check current WarEra terms and use only procedures permitted for the chosen credential/access mode.

## Next actions

1. Connect the project to Vercel, deploy, then live-test player search, profile, game assets, and Eco market prices.
2. Implement Wallet using the documented `transaction.getPaginatedTransactions` schema and a clear user-ID input; do not imply it is a private account balance.
3. Implement War/Combat only after confirming the current Node SDK procedure signatures and response fields.
4. Keep Analyzer limited to calculations supported by verified API data; do not invent combat formulas.
5. Identify official/public game asset URLs and permitted reuse terms before adding more artwork.

## Reference links

- Official API docs: https://api2.warera.io/docs/
- Community API documentation (unofficial): https://github.com/majimawrks/warera-api-docs
- Community fetch utility (unofficial): https://github.com/majimawrks/warera-fetch
- WarEra API client docs: https://wareraprojects.github.io/api-client-py/


## Deployment and live verification — 2026-12-08

- Vercel project `forge` is linked to `Lucifer2o0/FORGE`, production branch `main`.
- Fixed invalid function runtime configuration by removing the unsupported `nodejs22.x` function runtime override from `vercel.json`; Vercel now selects its default Node runtime.
- Production deployment reached `READY`: https://forge-blue-three.vercel.app
- Live checks returned HTTP 200 for the home page, `/api/eco-prices`, `/api/game-assets`, `/api/player-search?q=Dog`, and `/api/player-profile?id=690d6b03becd7485dbb33b05`.
- Game asset endpoint currently returns null icon URLs for the six selected slots. Do not fabricate artwork.
- GitHub Actions run `48141161435` completed successfully for dependency installation and JavaScript syntax checks before the War feature was added.

## War overview implementation

- SDK procedure signatures were cross-checked against WarEraProjects/TRPC: `battle.getBattles({ isActive: true, limit: 25 })` returns an `items` list; `war.getById({ warId })` returns war-side summaries.
- `api/war-overview.js` returns up to 25 active battles with battle ID, war ID, round, attacker/defender country IDs, damage, hit counts, rounds won, and available war-level totals. War detail failures do not discard the battle list.
- The frontend loads this route when the War tab is selected and offers manual refresh.
- Country IDs are displayed as IDs; no country-name lookup has been added yet.
- Wallet navigation and module were removed; no wallet endpoint will be built.


## Combat explorer implementation

- `api/combat-details.js` validates a 24-character battle ID, calls documented `battle.getById` and `battle.getLiveBattleData`, then fetches `round.getLastHits` for the current round when available.
- Returns battle totals, live round points/damage/tick timing, and up to 30 latest hits per side with damage, critical/miss state, weapon/ammo identifiers and player IDs.
- Combat UI accepts a battle ID or opens one directly from the War overview.
- This is a data explorer, not a damage prediction/optimizer. No undocumented formula is used.
- Live deployment verification is pending for this latest Combat commit.


## Analyzer implementation

- Analyzer reuses the verified `/api/combat-details` response for a supplied battle ID.
- It calculates landed hits, misses, sample damage, average landed-hit damage, hit rate, critical hits, and critical rate separately for attacker and defender.
- All metrics are explicitly labelled as based on the latest records returned (up to 30 per side), not complete battle/lifetime totals.
- Live verification of the final Analyzer commit is pending.
