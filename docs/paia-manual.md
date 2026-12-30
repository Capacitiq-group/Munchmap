# PAIA Manual — MunchMap (South Africa)

Promotion of Access to Information Act 51 of 2000 — Section 51 manual.
Drafted for launch; legal review is a **launch gate** (see BUILD_REPORT.md).
Placeholders marked `[CONFIRM BEFORE PUBLICATION]`.

## 1. Information Officer

- Information Officer: `[CONFIRM BEFORE PUBLICATION — responsible director]`
- Deputy Information Officer: `[CONFIRM BEFORE PUBLICATION]`
- Registration with the Information Regulator: `[CONFIRM BEFORE PUBLICATION — registration reference]`
- Contact: privacy@munchmap.co.za · `[postal address]` · `[phone]`

## 2. Guide of the Information Regulator

The Regulator's guide (s10) is available at https://inforegulator.org.za. A copy is
obtainable from the Information Officer above.

## 3. Categories of records held

### 3.1 Automatically available
- This manual; pricing and fee rules (docs/pricing-fees.md); refund & dispute policy;
  subscription rules; mini-website guidelines; published restaurant mini-websites.

### 3.2 Restaurant onboarding and identity
- Restaurant member accounts (users collection: name, email, phone, avatar, account type)
- Restaurant records (name, slug, status, settings, delivery mode, contact)
- KYC/KYB verification records (Didit session status, decision summary, Certificate of
  Acceptability and premises photos) — see 3.6 note on the Certificate of Analysis
- Payout account records (bank name, account name; account numbers stored as
  restricted/hidden fields)
- Subscription records (plan, state, billing period)

### 3.3 Orders and payments
- Orders (per channel incl. QR_TABLE/DINE_IN/COUNTER/WAITER), order items with price
  snapshots, order participants (for group orders), collection references
- Fee ledger lines (coordination fee, low-order fee, zero-commission audit lines)
- Payments, payment breakdowns (settlement legs, Paystack fee actually charged),
  refunds, chargebacks
- Delivery jobs (Uber Direct: pickup/dropoff, courier details)

### 3.4 Group orders, credits and referral
- Group-order champion records and participant allocations (submitted immutable records)
- Munch Credits ledger (welcome credit, referral, champion credits, spend, expiry, refund reversal)
- Welcome credit eligibility records (qualifying orders, claim state)
- Referral records (referrer/referred linkage, qualification state, accept-and-void tags)
- **Anti-abuse records:** keyed HMAC-SHA256 payment-instrument fingerprints
  (`payment_method_fingerprint_hmac`, `payment_method_type`, `payment_provider`,
  `hmac_key_version`), fraud check decisions and reason codes, appeal records.
  Raw instrument numbers are never stored. Legitimate interest: prevention of
  credit fraud (welcome/referral). Shared instruments never block ordinary ordering —
  only credit eligibility; an appeals path is provided.

### 3.5 Website, profiles and communications
- Restaurant mini-website profiles, published versions, media assets (alt text, rights
  confirmation, AI disclosure)
- Content reports (misleading imagery, undisclosed AI imagery, copyright, other)
- SEO profiles (slug, canonical, indexation state)
- Transactional email records (Resend send metadata; no email bodies retained beyond logs)

### 3.6 Security records
- Login events: event type, device hash, IP hash (salted), device summary,
  approximate location hint, unfamiliar flag
- MFA enrolment records (AES-256-GCM-encrypted TOTP secrets)
- [CONFIRM BEFORE PUBLICATION] Certificate of Analysis records: **NOT included** in
  this manual's record categories — the Certificate of Acceptability (food-safety
  document) is held; whether an independent Certificate of Analysis category exists
  depends on the operational decision in `[CONFIRM BEFORE PUBLICATION]`. This manual
  intentionally omits CoA until confirmed.

### 3.7 Subscriptions, billing and platform fees
- Subscription lifecycle records (trial, grace, expiry, orders-disabled state)
- Low-order fee and coordination fee ledger records (fee basis snapshots)

## 4. Purposes of processing

Customer ordering and fulfilment; payment processing via Paystack; delivery dispatch via
Uber Direct; restaurant onboarding and verification; statutory food-safety document
handling; subscription billing; credits/referral programme administration and fraud
prevention; transactional email via Resend; product support; legal compliance.

## 5. Recipients

- Paystack Payments (Pty) Ltd — payment processing, instrument fingerprints for fraud
  checks
- Uber Direct (delivery dispatch) — pickup/dropoff contact details
- Didit — identity verification sessions
- Resend — transactional email delivery
- Hosting/infrastructure providers `[CONFIRM BEFORE PUBLICATION]`
- Law enforcement/regulators where legally required

## 6. Planned transborder flows

Paystack (ZA), Didit, Resend and Uber operate internationally; safeguards are
contractual (SCCs) `[CONFIRM BEFORE PUBLICATION — DPA references]`.

## 7. Access requests

1. Complete the Regulator's Form C (request for access to record).
2. Submit to the Information Officer (contact in §1).
3. We respond within 30 days; fees per the Regulator's tariff where applicable.
4. Requests about one's own personal information may alternatively use POPIA data
   subject rights (access/correction/deletion) via privacy@munchmap.co.za.

## 8. Availability of the manual

Published at munchmap.co.za/paia-manual and available at the registered office.
Revised when record categories or recipients change.

## 9. Retention summary

| Category | Retention |
|---|---|
| Orders/fee ledger/payments | 5 years (tax + dispute windows) |
| Refunds/chargebacks | 5 years |
| Credits/referral/abuse records | 3 years after last activity |
| Login events | 12 months |
| KYC documents | Duration of relationship + 5 years |
| Media assets | Until removed by the restaurant or moderation |
