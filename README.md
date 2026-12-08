# FORGE — WarEra Tools

An independent WarEra companion interface with a dark navy / neon blue visual identity.

## Current status
- Responsive navigation: Combat, Eco, Player, War, Analyzer.
- Player username search interface.
- Live Eco market prices, War active-battle overview, Combat battle/round hit explorer, and sample-based Analyzer metrics using documented WarEra API procedures.
- Wallet has been intentionally removed from the navigation and project scope.
- Player lookup backend at `/api/player-search` using the WarEraProjects tRPC client; deployment requires a Node serverless host such as Vercel.
- Equipment/item preview loads available `iconImg` URLs from the documented WarEra `gameConfig.getGameConfig` response; weapon icon rendering still needs separate verification.

## Important integration notes
The site is deployed on Vercel. Player lookup, player profile, Eco market prices, and the War overview route have been live-tested. Before public release, verify the current WarEra API procedures, schemas, authentication requirements, rate limits and terms of use. Do not ask users for their WarEra password. Keep any private API credentials server-side.

The equipment preview uses the documented game configuration as its asset source. Some slots may remain placeholders when the API does not return a direct image URL. Weapon icons are not yet mapped.

## Run locally
1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Run `npm run dev` to start the Vercel development server.
4. Run `npm run check` to validate JavaScript syntax.
5. Open the local URL printed in the terminal.

Deploy by importing the repository into Vercel. GitHub Actions runs dependency installation and JavaScript syntax checks on pushes and pull requests to `main`. Optionally set `WARERA_API_KEY` as a server-side environment variable; never expose it in browser code. Anonymous requests are possible but have stricter upstream limits. The backend routes will not work on static-only hosting such as GitHub Pages without a separate serverless backend.

## Project
- `index.html` — app structure
- `styles.css` — dark neon blue responsive styling
- `app.js` — navigation and search UI
