# NUMO Preview Guide

See all four apps running before deploying to a VPS.

## Run locally (recommended)
1. Clone the repo, `pnpm install --frozen-lockfile`
2. Build: `pnpm --filter @numo/app-customer build` (repeat per app)
3. Install PocketBase 0.29.3, import schema, create superuser
4. Seed: `node scripts/bootstrap-pilot.mjs`
5. Start: `cd apps/customer && node scripts/start.mjs` (repeat per app, different ports)
6. Open: customer :3001, restaurant :3002, admin :3003, website :3004, PB :8090

## Demo credentials
admin@numo.local / preview1234 (PB superuser) · owner@numo.demo / preview1234 · customer@numo.demo / preview1234

## Realtime check
Place an order in the customer app → KDS in the restaurant portal shows it within 2 seconds.

## Note
Push notifications and PWA install require HTTPS. On localhost they are unavailable but everything else works.
