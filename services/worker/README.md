# MunchMap Worker

Python service in the MunchMap monorepo that owns everything the web apps should not do themselves: QR code generation, link shortening, and intake of verified Paystack webhook events.

Per the platform rules: **the web apps never generate QR codes and never shorten links** — both only ever happen through this service. There is **no wallet and no payouts** in this service (or anywhere in the new platform): payment initiation and reconciliation live in `services/api`. This port of the old `munchmap-automation` service removed the entire payout/wallet feature set (payout logic, payout runner, scheduler, payout endpoints, payout email templates, Paystack transfer calls).

## Endpoints

| Method | Path | Auth | What it does |
|---|---|---|---|
| `POST` | `/links` | required | Create a short link, get back `{code, short_url, record_id}` |
| `GET` | `/r/{code}` | **public** | Redirect to the link's target — this is the URL printed on stickers, table cards, and menus |
| `POST` | `/qr` | required | Generate a QR PNG for a URL, returned as `image/png` |
| `POST` | `/webhooks/paystack` | Paystack signature | Receive verified Paystack events (logged only — reconciliation happens in `services/api`) |
| `GET` | `/health` | **public** | Liveness probe |

## Auth rules

Write endpoints (`POST /links`, `POST /qr`) accept a Bearer token (`Authorization: Bearer <token>`) in exactly two forms — anything else is a `401`:

1. **Platform service token** — the token equals `WORKER_SHARED_SECRET`. This is machine-to-machine auth for `services/api`, trusted to write links for **any** restaurant (that side has already done its own authorization).
2. **PocketBase user token** — any other token is validated against PocketBase by POSTing `{POCKETBASE_URL}/api/collections/users/auth-refresh` with the raw token. A `200` authenticates the user; `401`/`403` from PocketBase are returned to the caller as `401`. Validation results are cached in memory for 60 seconds, keyed by the SHA-256 hash of the token (never the plaintext), so repeated requests with the same token cost one PocketBase round-trip per minute.

On top of authentication, `POST /links` with `link_type: restaurant_ordering` enforces **ownership** for user tokens: the payload's `restaurant_id` must be a restaurant the authenticated user belongs to (a single cheap read against the PocketBase `restaurant_members` collection, filtered by `user` + `restaurant`). Non-members get `403`. The shared service secret bypasses this check by design.

`GET /r/{code}` stays public on purpose: customers scanning stickers and QR codes have no account and no token.

## What's in here

| Module | Owns |
|---|---|
| `app/services/link_logic.py` | Pure short-link rules: request validation, candidate code generation, short URL format |
| `app/services/link_service.py` | I/O layer: uniqueness check against PocketBase, link creation, redirect resolution, click tracking |
| `app/services/link_authz.py` | Restaurant-membership authorization for restaurant-scoped writes |
| `app/services/qr_service.py` | QR image generation (restaurant ordering QR, order collection QR) |
| `app/services/email_service.py` | All transactional email via Resend — password resets, order confirmations, credit notifications (welcome + referral), verification status, disputes |
| `app/auth_dependency.py` | `require_user_auth` FastAPI dependency: shared-secret or PocketBase user token, with a 60s hash-keyed validation cache |
| `app/pocketbase_client.py` | Thin async wrapper around the PocketBase REST API (superuser auth via `/api/collections/_superusers/auth-with-password`) |
| `app/paystack_client.py` | Paystack webhook signature verification only (HMAC-SHA512) |
| `app/main.py` | FastAPI app wiring it all together |
| `app/services/seo_service.py` | Stub reserved for the Ollama-backed SEO assistant (see its docstring) |

## Why the logic is split the way it is

Every service is split into **pure logic** (no network calls, fully unit-testable, zero external dependencies) and a thin **I/O layer** (the actual HTTP calls to PocketBase/Resend). `test_link_logic.py` and `test_shortcode.py` need no credentials at all; the mocked-I/O tests (`test_auth_dependency.py`, `test_link_authz.py`) use `respx` to fake the HTTP layer, so they also need no real credentials — they check that this code calls PocketBase correctly, not that PocketBase actually responds correctly.

## Setup

```bash
python3 -m venv venv
source venv/bin/activate   # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env
# fill in .env with real values
```

## Running the tests

```bash
python3 -m pytest tests -q
```

All tests pass with no network access and no real credentials.

## Running the service locally

```bash
uvicorn app.main:app --reload --port 8000
```

Then `http://localhost:8000/docs` gives you the interactive API docs FastAPI generates automatically.

## Environment variables (`.env`)

See `.env.example` for the full list. The important ones:

- `POCKETBASE_URL`, `POCKETBASE_ADMIN_EMAIL`, `POCKETBASE_ADMIN_PASSWORD` — service-level PocketBase superuser auth, not a per-user token
- `PAYSTACK_SECRET_KEY` — used to verify inbound webhook signatures (Paystack signs webhooks with your secret key itself; see `paystack_client.py` for the exact HMAC check). No Paystack API calls are made from this service.
- `RESEND_API_KEY` — all transactional email goes through Resend. No other email provider anywhere in this codebase.
- `SHORT_LINK_BASE_URL` — e.g. `https://mm.synkra.co.za` — the domain short links resolve from. Keep this short since it's printed on stickers and menus.
- `WORKER_SHARED_SECRET` — optional machine-to-machine Bearer secret for the write endpoints; see "Auth rules" above. Leave empty to accept only PocketBase user tokens.

## PocketBase collections this service touches

- `short_links` (owned by this service): `code` (unique text), `target_url`, `link_type` (`restaurant_ordering` | `order_collection`), `restaurant` (relation, optional), `order` (relation, optional), `click_count`, `created_at`
- `restaurant_members` (read-only here; owned by the main schema): `user` (relation → users), `restaurant` (relation → restaurants) — used by the membership check in `link_authz.py`
- `qr_codes` (future): `/qr` currently returns the PNG directly; persisting rendered codes here is deliberately left until the main build's file-storage approach is confirmed

There is no `payouts` collection and no wallet fields on `restaurants` — that whole feature set was removed from the platform.

## What's deliberately NOT in this service

- **Payment reconciliation.** `charge.success` / `refund.processed` events arriving on the webhook are verified and logged, then left to `services/api`, which owns order, refund, and Munch Credits state.
- **SEO assistant (Ollama-backed).** On hold pending confirmation of which model is installed on the self-hosted Ollama instance — a stub module (`app/services/seo_service.py`) reserves the integration point.
- **Scheduler.** The old payout scheduler/entrypoint was removed with the payout feature; this service has no background jobs.
