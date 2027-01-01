/**
 * Iteration-2 decisions as implemented rules (unit tests, no network).
 */

import { beforeAll, describe, expect, it } from "vitest";

import {
  computeDeliveryProcessingPassThrough,
  publishedFeeEstimateCents,
  allocateCreditsToShares,
  PASS_THROUGH_DISCLOSURE_TEXT,
  PASS_THROUGH_DISCLOSURE_VERSION,
} from "../src/payments/pass-through.js";
import {
  coordinationFeeRefundDecision,
  lowOrderFeeRefundDecision,
  deliveryFeeRefundDecision,
  passThroughRefundDecision,
  computeRefundPlan,
} from "../src/payments/refund-rules.js";
import { apportionLowOrderFee } from "@numo/fees";
import {
  championTierForCoordinationFees,
} from "../src/credits/champion-credits.js";
import { monthKeyFor, DEFAULT_CREDIT_BUDGET } from "../src/credits/credit-budget.js";
import { fingerprintInstrument } from "../src/credits/credits-service.js";
import { buildSplitFromOrder } from "../src/payments/payment-service.js";
import { MockUberQuoteProvider, validateQuoteForCheckout, quoteNeedsRefresh } from "../src/delivery/uber-quotes.js";

// ---------------------------------------------------------------------------
// §6 Delivery processing pass-through
// ---------------------------------------------------------------------------

const ZA_TIERS = [
  { min_minor: 2000, max_minor: 2999, credit_minor: 2000 },
  { min_minor: 3000, max_minor: 3999, credit_minor: 3000 },
  { min_minor: 4000, max_minor: null, credit_minor: 4000 },
];

describe("delivery processing pass-through (locked §6)", () => {
  it("computes the delivery-attributable fee with VAT on the R285/R12 shape", () => {
    // T = 28500 + 0 + 1200 = 29700; F = (29700*0.029+100)*1.15 = 1105 (floored);
    // pass = floor(1105 * 1200/29700) = 44
    const result = computeDeliveryProcessingPassThrough({
      foodSubtotalCents: 28500,
      numoFeesCents: 0,
      deliveryCents: 1200,
      method: "card",
    });
    expect(result.feeEstimateCents).toBe(1105);
    expect(result.passThroughCents).toBe(44);
    expect(result.scope).toBe("delivery_only");
    expect(result.disclosureVersion).toBe(PASS_THROUGH_DISCLOSURE_VERSION);
    expect(result.disclosureText).toBe(PASS_THROUGH_DISCLOSURE_TEXT);
  });

  it("EFT uses the 2% published rate (no fixed cent)", () => {
    // T = 7300; EFT: floor((7300*0.02)*1.15) = floor(146*1.15) = floor(167.9) = 167
    expect(publishedFeeEstimateCents(7300, "eft")).toBe(167);
    // international 3.1% + R1
    expect(publishedFeeEstimateCents(7300, "international")).toBe(Math.floor((7300 * 0.031 + 100) * 1.15));
  });

  it("computes only on the card/EFT-funded portion when credits cover part of delivery", () => {
    // delivery R12, credits cover R5 of it → card-funded delivery R7.
    // T = 5500+600+1200 = 7300; card T = 7300-500 = 6800;
    // F = floor((6800*0.029+100)*1.15) = floor((197.2+100)*1.15)=floor(297.2*1.15)=floor(341.78)=341
    // pass = floor(341*700/6800) = floor(35.10) = 35
    const result = computeDeliveryProcessingPassThrough({
      foodSubtotalCents: 5500,
      numoFeesCents: 600,
      deliveryCents: 1200,
      method: "card",
      cardFundedDeliveryCents: 700,
    });
    expect(result.cardFundedTotalCents).toBe(6800);
    expect(result.passThroughCents).toBe(35);
  });

  it("zero pass-through when credits fully cover delivery", () => {
    const result = computeDeliveryProcessingPassThrough({
      foodSubtotalCents: 5500,
      numoFeesCents: 600,
      deliveryCents: 1200,
      method: "card",
      cardFundedDeliveryCents: 0,
    });
    expect(result.passThroughCents).toBe(0);
  });

  it("never rounds the customer line up (remainder absorbed by NUMO)", () => {
    for (let delivery = 100; delivery < 5000; delivery += 173) {
      const result = computeDeliveryProcessingPassThrough({
        foodSubtotalCents: 12345,
        numoFeesCents: 600,
        deliveryCents: delivery,
        method: "card",
      });
      const exact = (result.feeEstimateCents * delivery) / result.cardFundedTotalCents;
      expect(result.passThroughCents).toBe(Math.floor(exact));
    }
  });

  it("credits offset NUMO's share FIRST: fees, then delivery, then food", () => {
    const allocation = allocateCreditsToShares({
      creditsAppliedCents: 2000,
      numoFeesCents: 600,
      deliveryCents: 1200,
      foodSubtotalCents: 5500,
    });
    expect(allocation).toEqual({ appliedToFeesCents: 600, appliedToDeliveryCents: 1200, appliedToFoodCents: 200 });
  });
});

// ---------------------------------------------------------------------------
// §5.5 refund rules
// ---------------------------------------------------------------------------

describe("refund rules (locked §5.5)", () => {
  it("coordination fee: refundable only for cancellations/platform error/duplicate/unavailable", () => {
    expect(coordinationFeeRefundDecision("restaurant_cancellation").refundable).toBe(true);
    expect(coordinationFeeRefundDecision("platform_error").refundable).toBe(true);
    expect(coordinationFeeRefundDecision("duplicate_charge").refundable).toBe(true);
    expect(coordinationFeeRefundDecision("item_unavailable")).toMatchObject({ refundable: true, portion: "share" });
    for (const cause of ["customer_initiated", "payment_error", "delivery_failed", "delivered_dispute"] as const) {
      expect(coordinationFeeRefundDecision(cause).refundable).toBe(false);
    }
  });

  it("R6: non-refundable except restaurant/platform cancellation or payment error", () => {
    expect(lowOrderFeeRefundDecision("customer_initiated").refundable).toBe(false);
    expect(lowOrderFeeRefundDecision("restaurant_cancellation").refundable).toBe(true);
    expect(lowOrderFeeRefundDecision("platform_cancellation").refundable).toBe(true);
    expect(lowOrderFeeRefundDecision("payment_error").refundable).toBe(true);
    expect(lowOrderFeeRefundDecision("item_unavailable").refundable).toBe(false);
  });

  it("delivery fee: full refund when Uber failed, none once delivered", () => {
    expect(deliveryFeeRefundDecision("delivery_failed", { delivered: false, uberFailed: true })).toMatchObject({ refundable: true, portion: "full" });
    expect(deliveryFeeRefundDecision("delivered_dispute", { delivered: true, uberFailed: false }).refundable).toBe(false);
    expect(deliveryFeeRefundDecision("restaurant_cancellation", { delivered: false, uberFailed: false }).refundable).toBe(true);
    expect(deliveryFeeRefundDecision("customer_initiated", { delivered: false, uberFailed: false }).refundable).toBe(false);
  });

  it("pass-through is never refundable", () => {
    expect(passThroughRefundDecision()).toMatchObject({ refundable: false, portion: "none" });
  });

  it("full plan for a delivered customer-initiated refund keeps all fees + delivery", () => {
    const plan = computeRefundPlan({
      cause: "customer_initiated",
      foodSubtotalPostDiscountCents: 5500,
      deliveryCents: 1200,
      lowOrderFeeCents: 600,
      coordinationFeeCents: 300,
      deliveryProcessingFeeCents: 58,
      delivered: true,
    });
    expect(plan.foodRefundCents).toBe(5500);
    expect(plan.deliveryRefundCents).toBe(0);
    expect(plan.lowOrderFeeRefundCents).toBe(0);
    expect(plan.coordinationFeeRefundCents).toBe(0);
    expect(plan.passThroughRefundCents).toBe(0);
    expect(plan.totalRefundCents).toBe(5500);
  });
});

// ---------------------------------------------------------------------------
// §5.4 R6 apportionment
// ---------------------------------------------------------------------------

describe("R6 apportionment across group participants", () => {
  it("proportional by pre-discount food share, remainder to the largest share", () => {
    // foods 1000/1000/999 → floor shares 200/200/199 = 599, remainder 1 → first (largest, tie-break)
    const shares = apportionLowOrderFee(
      [
        { participantId: "a", preDiscountFoodSubtotalCents: 1000 },
        { participantId: "b", preDiscountFoodSubtotalCents: 1000 },
        { participantId: "c", preDiscountFoodSubtotalCents: 999 },
      ],
      600,
    );
    expect(shares.get("a")).toBe(201);
    expect(shares.get("b")).toBe(200);
    expect(shares.get("c")).toBe(199);
    expect([...shares.values()].reduce((s, v) => s + v, 0)).toBe(600);
  });

  it("organiser is never stuck with others' share (exact division case)", () => {
    const shares = apportionLowOrderFee(
      [
        { participantId: "champ", preDiscountFoodSubtotalCents: 3000 },
        { participantId: "p2", preDiscountFoodSubtotalCents: 2000 },
        { participantId: "p3", preDiscountFoodSubtotalCents: 1000 },
      ],
      600,
    );
    expect(shares.get("champ")).toBe(300);
    expect(shares.get("p2")).toBe(200);
    expect(shares.get("p3")).toBe(100);
  });

  it("zero fee apportions nothing", () => {
    const shares = apportionLowOrderFee([{ participantId: "a", preDiscountFoodSubtotalCents: 28500 }], 0);
    expect(shares.get("a")).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// §5.6 champion credit tiers
// ---------------------------------------------------------------------------

describe("champion credit tiers funded from coordination fees", () => {
  it("tiers are R20/R30/R40 and require full fee coverage", () => {
    // tier selection stays tier-based; issuance is cap-at-fees below the
    // lowest tier (pre-start #3) — covered by the live Flow C test
    expect(championTierForCoordinationFees(1999, ZA_TIERS)).toBeNull();
    expect(championTierForCoordinationFees(2000, ZA_TIERS)).toBe(2000);
    expect(championTierForCoordinationFees(2001, ZA_TIERS)).toBe(2000);
    expect(championTierForCoordinationFees(3000, ZA_TIERS)).toBe(3000);
    expect(championTierForCoordinationFees(3999, ZA_TIERS)).toBe(3000);
    expect(championTierForCoordinationFees(4000, ZA_TIERS)).toBe(4000);
    expect(championTierForCoordinationFees(10000, ZA_TIERS)).toBe(4000);
  });
});

// ---------------------------------------------------------------------------
// §5.2 credit budget cap
// ---------------------------------------------------------------------------

describe("monthly credit budget cap (5% of MRR)", () => {
  it("month key uses Africa/Johannesburg (UTC+2)", () => {
    // 2026-12-31T22:30Z is already 2027-01-01 00:30 in Johannesburg
    expect(monthKeyFor(new Date("2026-12-31T22:30:00Z"))).toBe("2027-01");
    expect(monthKeyFor(new Date("2026-12-31T21:30:00Z"))).toBe("2026-12");
  });

  it("default config is 5% of MRR with an R200 floor", () => {
    expect(DEFAULT_CREDIT_BUDGET.percentOfMrr).toBe(0.05);
    expect(DEFAULT_CREDIT_BUDGET.floorCents).toBe(20000);
  });
});

// ---------------------------------------------------------------------------
// §3 fingerprint (card + EFT) stability
// ---------------------------------------------------------------------------

describe("instrument fingerprints (keyed HMAC-SHA256)", () => {
  it("same card across two transactions returns the SAME fingerprint (stability)", () => {
    const a = fingerprintInstrument({ methodType: "card", provider: "paystack", rawValue: "4084084084084081" });
    const b = fingerprintInstrument({ methodType: "card", provider: "paystack", rawValue: "4084 0840 8408 4081" });
    expect(a.hmac).toBe(b.hmac);
    expect(a.keyVersion).toBe(1);
    // TODO(sandbox): repeat against the real Paystack authorization once live
    // keys exist — verify Paystack returns a stable authorization/identifier
    // for the same card so the HMAC input is stable end-to-end.
  });

  it("EFT bank-account fingerprints use the same keyed HMAC (separate type space)", () => {
    const card = fingerprintInstrument({ methodType: "card", provider: "paystack", rawValue: "1234567890" });
    const bank = fingerprintInstrument({ methodType: "bank_account", provider: "paystack", rawValue: "1234567890" });
    expect(bank.hmac).toMatch(/^[0-9a-f]{64}$/);
    expect(bank.hmac).not.toBe(card.hmac);
    // same bank details → same fingerprint
    const bank2 = fingerprintInstrument({ methodType: "bank_account", provider: "paystack", rawValue: "1234 5678 90" });
    expect(bank2.hmac).toBe(bank.hmac);
  });
});

// ---------------------------------------------------------------------------
// §3 webhook split reconstruction
// ---------------------------------------------------------------------------

describe("split reconstruction from the persisted order", () => {
  it("uber delivery: restaurant food; NUMO fees + delivery + pass-through", () => {
    const split = buildSplitFromOrder({
      id: "o1",
      restaurant: "r1",
      order_reference: "MM-A",
      channel: "MARKETPLACE_DELIVERY",
      delivery_mode: "uber_direct",
      food_subtotal_post_discount_cents: 28500,
      delivery_cents: 1200,
      low_order_fee_cents: 0,
      coordination_fee_total_cents: 0,
      fees_total_cents: 0,
      credits_applied_cents: 0,
      delivery_processing_fee_cents: 44,
      order_total_cents: 29744,
    });
    expect(split).toEqual({ subaccountAmountCents: 28500, mainAccountAmountCents: 1244, chargeCents: 29744 });
  });

  it("collection: restaurant food + fees to NUMO", () => {
    const split = buildSplitFromOrder({
      id: "o2",
      restaurant: "r1",
      order_reference: "MM-B",
      channel: "MARKETPLACE_COLLECTION",
      delivery_mode: "collection",
      food_subtotal_post_discount_cents: 5500,
      delivery_cents: 0,
      low_order_fee_cents: 600,
      coordination_fee_total_cents: 0,
      fees_total_cents: 600,
      credits_applied_cents: 0,
      delivery_processing_fee_cents: 0,
      order_total_cents: 6100,
    });
    expect(split).toEqual({ subaccountAmountCents: 5500, mainAccountAmountCents: 600, chargeCents: 6100 });
  });

  it("restaurant courier: delivery in the restaurant share", () => {
    const split = buildSplitFromOrder({
      id: "o3",
      restaurant: "r1",
      order_reference: "MM-C",
      channel: "MARKETPLACE_DELIVERY",
      delivery_mode: "restaurant_courier",
      food_subtotal_post_discount_cents: 28500,
      delivery_cents: 1200,
      low_order_fee_cents: 0,
      coordination_fee_total_cents: 0,
      fees_total_cents: 0,
      credits_applied_cents: 0,
      delivery_processing_fee_cents: 0,
      order_total_cents: 29700,
    });
    expect(split).toEqual({ subaccountAmountCents: 29700, mainAccountAmountCents: 0, chargeCents: 29700 });
  });

  it("credits reduce the Paystack charge", () => {
    const split = buildSplitFromOrder({
      id: "o4",
      restaurant: "r1",
      order_reference: "MM-D",
      channel: "MARKETPLACE_DELIVERY",
      delivery_mode: "uber_direct",
      food_subtotal_post_discount_cents: 5500,
      delivery_cents: 1200,
      low_order_fee_cents: 600,
      coordination_fee_total_cents: 0,
      fees_total_cents: 600,
      credits_applied_cents: 2000,
      delivery_processing_fee_cents: 35,
      order_total_cents: 7335,
    });
    expect(split.chargeCents).toBe(5335);
    // credits consumed the whole NUMO share AND part of the restaurant's:
    // the subaccount is capped at the charge; the shortfall is NUMO's
    // liability recorded in payment_breakdowns (no wallet)
    expect(split.subaccountAmountCents).toBe(5335);
    expect(split.mainAccountAmountCents).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// §5.8 Uber quote adapter
// ---------------------------------------------------------------------------

describe("Uber quote adapter refuses without a live quote", () => {
  beforeAll(() => {});

  it("mock provider throws no_live_quote when nothing is injected", async () => {
    const provider = new MockUberQuoteProvider();
    await expect(provider.quote({ pickupAddress: "a", dropoffAddress: "b" })).rejects.toMatchObject({
      code: "no_live_quote",
    });
    expect(provider.isLive).toBe(false);
  });

  it("validateQuoteForCheckout rejects expired and undeliverable quotes", () => {
    const valid = { quote_id: "q1", fee_cents: 1200, eta_minutes: 30, expires_at: new Date(Date.now() + 60000).toISOString(), deliverable: true };
    expect(validateQuoteForCheckout(valid).quote_id).toBe("q1");
    expect(() => validateQuoteForCheckout({ ...valid, deliverable: false })).toThrow(/deliver/i);
    expect(() => validateQuoteForCheckout({ ...valid, expires_at: new Date(Date.now() - 1000).toISOString() })).toThrow(/expired/i);
    expect(() => validateQuoteForCheckout({ ...valid, fee_cents: 12.5 })).toThrow(/integer/i);
  });

  it("quoteNeedsRefresh flags expired quotes for re-quoting", () => {
    expect(quoteNeedsRefresh({ quote_id: "q", fee_cents: 1, eta_minutes: 1, expires_at: new Date(Date.now() - 1000).toISOString(), deliverable: true })).toBe(true);
    expect(quoteNeedsRefresh({ quote_id: "q", fee_cents: 1, eta_minutes: 1, expires_at: new Date(Date.now() + 60000).toISOString(), deliverable: true })).toBe(false);
  });
});
