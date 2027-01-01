# NUMO International Readiness

**Launch configures ZA only.** The architecture is multi-market ready; international expansion is not launched.

## What is multi-market now
- `market_config` collection: currency, locale, timezone, tax rate, fee thresholds, coordination tiers, credit amounts, subscription prices, policy windows, payment methods, cuisine taxonomy, allergen values, legal URLs.
- `packages/fees` engine: all thresholds/tiers from marketConfig (required param).
- Money: integer minor units, `minorUnitExponent` per currency (JPY 0, KWD 3, most 2), `Intl.NumberFormat` formatting, mixed-currency arithmetic refused.
- Schema: `currency` on money tables, `market_config_version` snapshot on orders, `country_code` seams on users/locations/orders.

## What blocks international launch
- **Paystack is Africa-only** (NG/GH/ZA/KE live; CI/EG beta). UK/EU/US requires a separate payment provider adapter (PaymentProvider interface exists), a local legal entity, and local VAT/GDPR compliance.
- **PocketBase is single-server SQLite.** Multi-region needs Postgres or per-region instances.
- **Adding a market later**: market_config row + PaymentProvider adapter + legal docs (Terms/Privacy/PAIA-equivalent) + local entity + Resend domain. No code changes to the fee engine.
