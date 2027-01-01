# Sheikhdom — WarEra Tools

An independent, responsive WarEra toolkit with a dark navy / neon blue interface.

## Live project

https://sheikhdom-analyzer.vercel.app

## Sections

- **Combat** — inspect a battle by ID, live round stats, and recent hits.
- **Market** — current WarEra item market prices.
- **Player** — search public profiles and inspect available skills/equipment.
- **Build** — inspect a player's WarEra skill sheet and generate a War or Eco skill-point allocation estimate from the current skill levels.
- **War** — active battles and linked war summaries with official country names where available.
- **Analyzer** — hit rate, crit rate, average/median/best hit and weapon breakdown from the hits seen while a battle is open.

**Wallet is intentionally excluded** from the product and navigation.

## Integrations

- WarEra API client: `@wareraprojects/api`
- Serverless API routes run on Vercel; optional `WARERA_API_KEY` must remain server-side.
- Official game artwork is resolved from the WarEra media CDN and checked before being returned to the UI.
- Never ask users for their WarEra password. Do not invent API endpoints, item artwork, or combat formulas.

## Run locally

1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Run `npm run dev` to start Vercel's local development server.
4. Run `npm run check` to validate JavaScript syntax.
5. Open the local URL printed in the terminal.

## Deployment

The GitHub repository is connected to Vercel. Pushes to `main` trigger production deployments. GitHub Actions installs dependencies and runs syntax checks. GitHub Pages alone cannot run the `api/` serverless routes.

## Background data refresh

- `api/_shared.js` caches slow-changing WarEra data (countries, game config, finished rounds) in memory per warm instance.
- `/api/gear-market` prices each item and product at the median of its last 30 WarEra sales (10 for Mythic gear), with a separate price for every stat roll in `rolls` (`[...stats, price, sales]`, 0 sales = estimated from the item's other sales) (needs `WARERA_API_KEY`, otherwise the RealMarijn 7-day median is used), built live and cached by the CDN for 5 minutes. `?refresh=1` (needs `Authorization: Bearer $CRON_SECRET`) stores a copy in Vercel Blob, served only when the live build fails.
- Vercel Cron refreshes that copy daily. `.github/workflows/refresh-data.yml` refreshes it every 30 minutes once the repository secret `CRON_SECRET` is set (same value as on Vercel).

## Site statistics (/admin)

- `pulse.js` reports visits, page speed (LCP), errors and the players searched for to `/api/sheikhdom-stats?view=site`; `/admin` shows them. No cookies, tokens or anything about who searched are stored, and days are kept for 90 days.
- Needs an Upstash Redis store connected to the Vercel project (`KV_REST_API_URL`, `KV_REST_API_TOKEN`) and `ADMIN_KEY`, one password of 12 characters or more for each admin: `tony:password, ali:password` (no commas in a password). Redeploy after changing it. Ten wrong tries lock a network out for 15 minutes. Without them nothing is stored and nobody gets in.

## Known limits

- War currently displays country IDs; country-name resolution is not yet wired.
- Analyzer metrics describe only the latest hit records returned by WarEra, not full battle history.
- Combat is a data explorer, not a predictive damage optimizer; no undocumented formula is used.
- Some player profiles may return no equipped items.
