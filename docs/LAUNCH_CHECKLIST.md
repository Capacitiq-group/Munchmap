# NUMO Launch Checklist (target: 31 January 2027)

- [ ] DNS: A records numo.co.za / www / app / restaurant / admin / api → VPS IP (registrar, no proxy)
- [ ] HTTPS: Caddy certificates obtained for all six hosts (check via browser)
- [ ] Env: `.env` complete; `node scripts/validate-env.mjs` passes (`PILOT_PROFILE=paid` when payments on)
- [ ] **Gate #1 — Paystack sandbox scripts run with real sk_test keys, outputs pasted**: fingerprint stability, R297 split, webhook tamper test
- [ ] Resend: domain numo.co.za verified (SPF/DKIM), from = hello@numo.co.za, aliases privacy@/support@/admin@ deliver to hello@
- [ ] VAPID keys generated (`npx web-push generate-vapid-keys`), set as env; push tested over HTTPS
- [ ] Legal: Terms + Privacy + PAIA drafts reviewed by lawyer; remove DRAFT banners
- [ ] Pilot restaurant onboarded (bootstrap + MFA + menu + hours + photos)
- [ ] First live order: card → paid → accepted&prepare → collected → review
- [ ] Refund test: full refund via admin queue; customer sees credits/refund
- [ ] Counter order + KDS flow tested on-site (tablet)
- [ ] Group order tested (3 participants)
- [ ] Backup: cron for backup-db.mjs + off-box copy verified; restore rehearsed
- [ ] Smoke: `node scripts/smoke-pilot.mjs` all PASS post-DNS
- [ ] Rollback rehearsed: checkout previous tag + compose up -d --build
- [ ] On-call contact filled in PILOT_RUNBOOK §Incidents
