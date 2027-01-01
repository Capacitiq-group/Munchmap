# MunchMap Build Report — Iteration 9 (PWA + push + collection lifecycle)

**Date:** 2027-01-01 · **Base:** `v0.8.0-iteration8` · **Tag:** `v0.9.0-iteration9`

---

## Pre-start answers

1. **PAT** — ✅ zero occurrences (history/tree/config, scanned at start + pre-push).
2. **Order statuses** (exact, from schema): draft, submitted, confirmed, preparing,
   ready_for_delivery, out_for_delivery, ready_for_collection,
   awaiting_payment_at_till, paid_at_till, **collected** ✅ (already distinct
   from delivered — added iteration 3), completed, cancelled, refunded,
   disputed. The brief's `placed` maps to our `submitted`; `accepted` exists in
   schema for future flexibility (kept).
3. **Per-order collection QR** — did NOT exist (iteration-7 QR was table QR
   only). **Added this iteration**: collection orders render a per-order QR on
   the customer order detail; the restaurant confirms by reference lookup.
4. **`customer_en_route_at` / "I'm Heading to Collect"** — did NOT exist.
   **Added** (§2 Decision 3).
5. **Auto-cancel timeout** — did NOT exist. **Added** (§2 Decision 2).
6. **VAPID keys** — ✅ confirmed not configured. The push stack registers/sends
   with an injectable transport that degrades to `vapid_not_configured`
   (logged) until keys exist — never breaks the app.

---

## §2 Collection lifecycle — implemented, live-tested

| Decision | Implementation | Test |
|---|---|---|
| 1. Accept & Prepare one step | `acceptAndPrepare`: submitted/accepted/placed → preparing; terminal-state guard | live ✅ |
| 2. Auto-cancel timeout | `autoCancelSweep`: marketplace-only, till orders excluded; refund via refunds row + credits reversal; `reliability_events` row; warn window surfaced | live ✅ |
| 3. Heading to Collect | `headingToCollect`: preparing/ready only, collection orders only; sets `customer_en_route_at`; NO status change | live ✅ |
| `collected` terminal | `confirmCollected`: either actor, from ready/ready_for_collection only; KDS `served`→`collected` reporting mapping (no history rewrite) | live ✅ |
| Collection QR | Client-side render of the order reference; restaurant confirms by reference search | ⚠️ wired, pixel-level unverified |
| Dispute window | Opens on `collected` (informational timer per locked refund policy) | policy-governed |

## §3 PWA — per app

*(filled after the app agent reports)*

## §4 Push — infrastructure + events

*(filled after the app agent reports)*

## §5 New features

*(filled after the app agent reports)*

## Exact test counts

*(filled at the end)*

## Remaining gaps

*(filled at the end)*
