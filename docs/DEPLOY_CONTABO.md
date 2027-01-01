# Deploying NUMO — single Contabo VPS + Caddy

Primary path for the first 3 months: ONE Contabo Cloud VPS 10 (4 vCPU / 8 GB /
75 GB NVMe, Ubuntu 24.04 LTS) running docker-compose + Caddy. No Cloudflare,
no Vercel, no Supabase. Caddy handles Let's Encrypt automatically.

## 1. Provision

1. Order Contabo Cloud VPS 10, Ubuntu 24.04 LTS (closest region to
   Johannesburg; EU if no SA option — ~150–200ms RTT acceptable for pilot).
2. Hardening: create a non-root sudo user; SSH keys only
   (`PasswordAuthentication no`); `ufw allow 22,80,443 && ufw enable`;
   fail2ban optional.

## 2. Install

```bash
curl -fsSL https://get.docker.com | sh   # Docker + compose plugin
```

## 3. Deploy

```bash
git clone https://github.com/Capacitiq-group/numo && cd numo
cp docs/.env.example .env && nano .env    # set secrets; NEVER commit .env
node scripts/validate-env.mjs             # refuses to start on missing vars
docker compose -f docker-compose.pilot.yml up -d
node scripts/bootstrap-pilot.mjs          # superuser + pilot tenant
node scripts/smoke-pilot.mjs              # all PASS before DNS switch
```

## 4. DNS (at the registrar — no proxy layer)

A records for `numo.co.za`, `www`, `app`, `restaurant`, `admin`, `api` →
VPS IPv4. Leave MX/SPF/DKIM with Zoho + Resend. Caddy obtains certificates
automatically on first request.

## 5. Admin protection

`caddy hash-password` → put user + hash in `.env` as
`ADMIN_BASIC_AUTH_USER` / `ADMIN_BASIC_AUTH_HASH` (Caddy 2.8 `basic_auth`
directive). This is defence-in-depth on top of app login + MFA.

## 6. Email

Zoho Forever Free: one real mailbox `hello@numo.co.za`; `privacy@`,
`support@`, `admin@` are aliases delivering to it. Resend sends from
`hello@numo.co.za` (set `RESEND_FROM_EMAIL`) with the domain verified.

## 7. Backups & rollback

- Daily: `node scripts/backup-db.mjs` (cron) + off-box copy of
  `backups/*.tar.gz`.
- Restore: stop PB → `BACKUP_FILE=... node scripts/restore-db.mjs` → start →
  `node scripts/smoke-pilot.mjs`.
- Rollback: `git checkout v0.9.0-iteration9 && docker compose -f
  docker-compose.pilot.yml up -d --build`.

## 8. Note on PocketBase + persistent disk

PocketBase keeps state in `pb_data/` (compose volume `pb_data`) and loads the
JS hooks from `pb_hooks/` — both baked/mounted by the compose file. This is
why serverless hosts (Vercel/Supabase/Cloudflare) are out of scope: PB needs a
persistent disk and process-local hooks.
