/// <reference path="../pb_data/types.d.ts" />
/**
 * Financial-record immutability, enforced INSIDE PocketBase (runs for all
 * clients including superuser — services/api must use adjustments, and does).
 *
 * - orders: financial fields are immutable after creation; status/payment
 *   lifecycle fields may change.
 * - fee_ledger, order_items, order_participants, order_adjustments,
 *   credits_ledger, champion_credit_ledger, discounts_applied: append-only
 *   (no updates at all).
 * - financial records cannot be deleted.
 *
 * Deploy: place this file in the pb_hooks directory adjacent to pb_data
 * (or pass --hooksDir). Loaded automatically by PocketBase 0.23+.
 *
 * IMPORTANT (PB 0.29 JSVM): do NOT declare top-level const/let in this file —
 * constants must live INSIDE each handler or hook execution breaks
 * (reproduced and verified on 0.29.3).
 */

// ---------------------------------------------------------------------------
// orders — financial fields locked; lifecycle fields free
// ---------------------------------------------------------------------------
onRecordUpdate((e) => {
  const ORDER_LOCKED_FIELDS = [
    "restaurant",
    "champion_user",
    "order_reference",
    "channel",
    "is_group_order",
    "food_subtotal_pre_discount_cents",
    "discount_total_cents",
    "food_subtotal_post_discount_cents",
    "delivery_cents",
    "low_order_fee_cents",
    "coordination_fee_total_cents",
    "fees_total_cents",
    "credits_applied_cents",
    "delivery_processing_fee_cents",
    "delivery_quote_id",
    "order_total_cents",
    "currency",
    "promotion",
    "collection_reference",
  ];
  const before = e.record.original();
  for (const f of ORDER_LOCKED_FIELDS) {
    if (String(e.record.get(f)) !== String(before.get(f))) {
      throw new BadRequestError(`orders.${f} is immutable; create an order_adjustments record instead`);
    }
  }
  e.next();
}, "orders");

// ---------------------------------------------------------------------------
// append-only ledger collections — no updates
// ---------------------------------------------------------------------------
onRecordUpdate((e) => {
  throw new BadRequestError(`${e.collection.name} is append-only; write a new record instead`);
},
  "fee_ledger",
  "order_items",
  "order_participants",
  "order_adjustments",
  "credits_ledger",
  "champion_credit_ledger",
  "discounts_applied",
);

// ---------------------------------------------------------------------------
// financial records cannot be deleted
// ---------------------------------------------------------------------------
onRecordDelete((e) => {
  throw new BadRequestError(`${e.collection.name} records cannot be deleted`);
},
  "orders",
  "fee_ledger",
  "order_items",
  "order_participants",
  "order_adjustments",
  "credits_ledger",
  "champion_credit_ledger",
  "payments",
  "payment_breakdowns",
  "refunds",
  "discounts_applied",
);
