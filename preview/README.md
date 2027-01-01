# NUMO Static UI Preview

Static, self-contained snapshots of the real NUMO apps with seeded demo data —
built so the UI can be reviewed on a tablet or any browser **before** the VPS
is paid for. The pages were captured from the running apps (headless Chrome)
after real logins, so dashboards, the KDS and auth pages show their actual
states.

**These are pictures, not the app.** Nothing is interactive: forms don't
submit, buttons don't advance tickets, totals don't update. Real-time flows
(Paystack payments, PocketBase realtime, push notifications, QR collection)
need the deployed backend — see `docs/DEPLOY_CONTABO.md`.

## View it

Open `site/index.html` — it links all captured screens grouped by app
(Website, Customer, Restaurant portal, Admin console).

- Demo data: 4 restaurants (one per layout preset), menu items, live orders
  across KDS states (incl. counter-channel tickets), reviews, leads,
  market_config, founding programme.
- Typography: Bebas Neue + Montserrat are self-hosted in `site/fonts/`.
- A fixed "← Preview index" bar on every snapshot returns to this gallery.

## Deploy options (tablet-friendly, in order of ease)

### A) Netlify Drop / Cloudflare Pages direct upload (easiest)

1. Zip this folder (`preview-site.zip` exists next to this README).
2. On the tablet: open `app.netlify.com/drop` (or `pages.cloudflare.com` →
   Direct Upload) in the browser.
3. Drag / pick the zip. You get a public URL immediately. Done.

### B) Vercel

1. Push this repo to GitHub (already at `Capacitiq-group/numo`).
2. vercel.com → Add New Project → import the repo.
3. Root Directory: `preview/site`. Framework Preset: **Other**. Deploy.
4. Note: Vercel Hobby is for non-commercial/personal use — fine for this
   private preview; move to Pro before any commercial use.

### C) GitHub Pages

1. `git subtree push --prefix preview/site origin gh-pages` (or copy
   `preview/site/*` to a `gh-pages` branch).
2. Repo Settings → Pages → deploy from `gh-pages`.
3. Note: Pages on a **private** repo needs GitHub Pro. If the repo is
   private, use A or B.

## Not captured (honest list)

| Screen | Why |
| --- | --- |
| Customer checkout | No dedicated `/checkout` route exists — order confirmation and payment happen on the restaurant profile and `/order-status` flow. |
| Restaurant portal "busy mode" screen | No dedicated screen — busy mode is set via API/admin; its customer-facing banner is visible on the captured home + Demo Kitchen profile. |
| Restaurant portal "founding partner" screen | No dedicated portal screen — founding lifecycle fields live on the admin restaurant detail. |
| Admin "moderation" / "founding partners" pages | No such routes exist in the console; review moderation surfaces in the verification queue / restaurant detail. |
| Group order in progress | Seeded orders are single-party; the group screen shows the real state for a non-group order. |
| Push notifications, PWA install | Require HTTPS + VAPID keys; not capturable in a static snapshot. |

## Regenerating the preview

From the monorepo root, with PocketBase on :8099 and the four apps running
(ports 3001–3004):

```sh
node scripts/seed-preview.mjs      # seed demo data (idempotent)
node scripts/capture-preview.mjs   # capture all screens (headless Chrome)
node scripts/build-preview-index.mjs  # rebuild the gallery
```

Requirements: `npm i -g agent-browser && agent-browser install`.
Auth is handled automatically: customer/staff logins run through the UI;
the restaurant portal uses its mandatory TOTP enrolment with the fixed
preview secret in `scripts/seed-preview.mjs` (preview-only value, never
use in production).

Preview env values (local only, not secrets): `POCKETBASE_URL`,
`SESSION_SECRET`, `MFA_ENCRYPTION_KEY`, `HMAC_FINGERPRINT_KEY` — see
`docs/PREVIEW_GUIDE.md` for the full run instructions.
