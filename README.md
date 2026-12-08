# FORGE — WarEra Tools

An independent WarEra companion interface with a dark navy / neon blue visual identity.

## Current status
- Responsive navigation: Combat, Eco, Player, Wallet, War, Analyzer.
- Player username search interface.
- Player lookup backend at `/api/player-search` using the WarEraProjects tRPC client; deployment requires a Node serverless host such as Vercel.
- Equipment/item preview loads available `iconImg` URLs from the documented WarEra `gameConfig.getGameConfig` response; weapon icon rendering still needs separate verification.

## Important integration notes
The player lookup and game-asset routes are implemented but have not yet been deployed or live-tested. Before public release, verify the current WarEra API procedures, schemas, authentication requirements, rate limits and terms of use. Do not ask users for their WarEra password. Keep any private API credentials server-side.

The equipment slots currently use neutral placeholders, not fabricated official game art. Replace them only with game assets whose source and permitted use have been verified.

## Run
This initial commit is a static frontend. Serve the repository root with any static web server. Deploy on Vercel (or adapt the serverless handler to another Node host). Optionally set `WARERA_API_KEY` as a server-side environment variable; never expose it in browser code. Without a key, anonymous requests are subject to stricter upstream limits.

## Project
- `index.html` — app structure
- `styles.css` — dark neon blue responsive styling
- `app.js` — navigation and search UI
