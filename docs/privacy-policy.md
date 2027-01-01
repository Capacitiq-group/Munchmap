# NUMO Privacy Policy

> **DRAFT — legal review pending.** Do not treat as final. Contact privacy@numo.co.za.

Last updated: 2027-01-01 · Operator: NUMO · Information Officer: [CONFIRM BEFORE PUBLICATION]

## 1. What we collect

- **Account**: name, email, phone (optional), avatar (optional).
- **Orders**: items, amounts (integer cents), delivery details, collection confirmations.
- **Payments**: processed by Paystack. We store only card metadata (brand, last 4, expiry) and an **HMAC-SHA256 fingerprint** of the payment instrument (keyed, rotatable) to prevent credit fraud. We never see or store raw card numbers.
- **Security**: login events with salted device/IP hashes and a coarse location hint; MFA enrolment (encrypted).
- **Anti-abuse**: fraud check decisions on credit eligibility (never blocks ordering), appeals.
- **Restaurant data**: menus, hours, KYC documents (via Didit; restricted), payout account (bank name; account numbers restricted), analytics.

## 2. Why (lawful basis — POPIA)

Order fulfilment (contract); payment processing and fraud prevention (legitimate interest / contract); marketing emails (consent — opt-in, off by default); legal compliance (obligation).

## 3. Who we share with

Paystack (payments), Uber Direct (delivery dispatch), Didit (identity verification), Resend (transactional email), hosting provider. No sale of data.

## 4. Your choices

- Marketing emails: off by default, toggle in Account.
- Order-update emails: on by default, toggle in Account.
- Push notifications: opt-in per device, off until you enable them.
- Access/correction/deletion requests: privacy@numo.co.za (PAIA/POPIA requests follow docs/paia-manual.md).

## 5. Retention

Orders/payments/fee records 5 years; refunds/chargebacks 5 years; credits/referral/abuse records 3 years after last activity; login events 12 months; KYC documents relationship + 5 years.

## 6. Security

Encrypted sessions, encrypted MFA secrets, keyed HMAC fingerprints (never unsalted hashes), append-only financial records, least-privilege database rules, audit log for admin overrides.
