# FORGE — WarEra Tools

An independent WarEra companion interface with a dark navy / neon blue visual identity.

## Current status
- Responsive navigation: Combat, Eco, Player, Wallet, War, Analyzer.
- Player username search interface.
- API request placeholder at `/api/player-search`.
- Equipment asset slots prepared for verified official game artwork.

## Important integration notes
Live player lookup is not implemented yet. Before connecting it, verify the current WarEra API procedures, schemas, authentication requirements, rate limits and terms of use. Do not ask users for their WarEra password. Keep any private API credentials server-side.

The equipment slots currently use neutral placeholders, not fabricated official game art. Replace them only with game assets whose source and permitted use have been verified.

## Run
This initial commit is a static frontend. Serve the repository root with any static web server. The API route must be added to a server before username search can return live player data.

## Project
- `index.html` — app structure
- `styles.css` — dark neon blue responsive styling
- `app.js` — navigation and search UI
