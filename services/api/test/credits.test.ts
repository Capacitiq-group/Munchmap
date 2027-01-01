import { describe, expect, it } from "vitest";

import {
  computeWelcomeEligibility,
  computeReferralOutcome,
  decideAbuseCheck,
  fingerprintInstrument,
  type CompletedOrderLike,
} from "../src/credits/credits-service.js";

// ZA market_config seed values (matching packages/fees/src/market-config.ts)
const WELCOME_CONFIG = { minOrders: 2, combinedMinor: 40000, windowDays: 30 };
const REFERRAL_CONFIG = {
  referrerMinMinor: 20000,
  referredFirstOrderMinor: 20000,
  rewardEachMinor: 2500,
  windowDays: 30,
  monthlyCap: 5,
};

const NOW = new Date("2026-12-15T09:00:00Z").getTime();
const DAY = 24 * 60 * 60 * 1000;

function order(partial: Partial<CompletedOrderLike>): CompletedOrderLike {
  return {
    orderId: "o1",
    status: "completed",
    completedAt: new Date(NOW - 2 * DAY).toISOString(),
    foodSubtotalPreDiscountCents: 25000,
    refunded: false,
    ...partial,
  };
}

describe("welcome credit eligibility", () => {
  it("qualifies with 2 completed orders totalling >= R400 pre-discount food", () => {
    const result = computeWelcomeEligibility(
      [order({ orderId: "a", foodSubtotalPreDiscountCents: 25000 }), order({ orderId: "b", foodSubtotalPreDiscountCents: 15000 })],
      new Date(NOW - 10 * DAY).toISOString(),
      WELCOME_CONFIG,
      NOW,
    );
    expect(result.status).toBe("qualified");
    expect(result.qualifyingOrderIds).toEqual(["a", "b"]);
  });

  it("does not qualify below R400 combined or with a single order", () => {
    const few = computeWelcomeEligibility(
      [order({ orderId: "a", foodSubtotalPreDiscountCents: 45000 })],
      new Date(NOW - 5 * DAY).toISOString(),
      WELCOME_CONFIG,
      NOW,
    );
    expect(few.status).toBe("pending");
    const small = computeWelcomeEligibility(
      [order({ orderId: "a", foodSubtotalPreDiscountCents: 25000 }), order({ orderId: "b", foodSubtotalPreDiscountCents: 10000 })],
      new Date(NOW - 5 * DAY).toISOString(),
      WELCOME_CONFIG,
      NOW,
    );
    expect(small.status).toBe("pending");
  });

  it("refunded orders do not count", () => {
    const result = computeWelcomeEligibility(
      [order({ orderId: "a", refunded: true, foodSubtotalPreDiscountCents: 25000 }), order({ orderId: "b", foodSubtotalPreDiscountCents: 25000 })],
      new Date(NOW - 5 * DAY).toISOString(),
      WELCOME_CONFIG,
      NOW,
    );
    expect(result.status).toBe("pending");
  });

  it("orders outside the 30-day window do not count; a stale account is expired", () => {
    const stale = computeWelcomeEligibility(
      [
        order({ orderId: "a", completedAt: new Date(NOW - 45 * DAY).toISOString(), foodSubtotalPreDiscountCents: 25000 }),
        order({ orderId: "b", foodSubtotalPreDiscountCents: 25000 }),
      ],
      new Date(NOW - 40 * DAY).toISOString(),
      WELCOME_CONFIG,
      NOW,
    );
    expect(stale.status).toBe("expired");

    const young = computeWelcomeEligibility(
      [
        order({ orderId: "a", completedAt: new Date(NOW - 45 * DAY).toISOString(), foodSubtotalPreDiscountCents: 25000 }),
        order({ orderId: "b", foodSubtotalPreDiscountCents: 25000 }),
      ],
      new Date(NOW - 10 * DAY).toISOString(),
      WELCOME_CONFIG,
      NOW,
    );
    expect(young.status).toBe("pending");
    expect(young.qualifyingOrderIds).toEqual(["b"]);
  });

  it("reports expired once the window passes", () => {
    const result = computeWelcomeEligibility(
      [order({ orderId: "a", foodSubtotalPreDiscountCents: 25000 })],
      new Date(NOW - 31 * DAY).toISOString(),
      WELCOME_CONFIG,
      NOW,
    );
    expect(result.status).toBe("expired");
  });
});

describe("referral outcomes", () => {
  const base = {
    referredAccountCreatedAt: new Date(NOW - 10 * DAY).toISOString(),
    referrerCompletedFoodSubtotalThisMonthCents: 30000,
    referrerNewReferralsThisMonth: 0,
    wasReferredWithOwnReferralCode: false,
    now: NOW,
  };

  it("pays R25 each side when the first order >= R200 completes in window", () => {
    const result = computeReferralOutcome({
      ...base,
      firstOrderCompletedAt: new Date(NOW - 3 * DAY).toISOString(),
      firstOrderFoodSubtotalPreDiscountCents: 22000,
      rules: REFERRAL_CONFIG,
    });
    expect(result.outcome).toBe("qualified");
    expect(result.payoutCents).toBe(2500);
  });

  it("referrer needs >= R200 completed food value in the calendar month", () => {
    const result = computeReferralOutcome({
      ...base,
      referrerCompletedFoodSubtotalThisMonthCents: 19999,
      rules: REFERRAL_CONFIG,
      firstOrderCompletedAt: new Date(NOW - 3 * DAY).toISOString(),
      firstOrderFoodSubtotalPreDiscountCents: 22000,
    });
    expect(result.outcome).toBe("pending");
    expect(result.voidReason).toBe("referrer_monthly_minimum_not_met");
  });

  it("first order below R200 stays pending until the window closes", () => {
    const result = computeReferralOutcome({
      ...base,
      firstOrderCompletedAt: new Date(NOW - 3 * DAY).toISOString(),
      firstOrderFoodSubtotalPreDiscountCents: 15000,
      rules: REFERRAL_CONFIG,
    });
    expect(result.outcome).toBe("pending");
    const expired = computeReferralOutcome({
      ...base,
      referredAccountCreatedAt: new Date(NOW - 31 * DAY).toISOString(),
      firstOrderCompletedAt: new Date(NOW - 25 * DAY).toISOString(),
      firstOrderFoodSubtotalPreDiscountCents: 15000,
      rules: REFERRAL_CONFIG,
    });
    expect(expired.outcome).toBe("expired");
  });

  it("6th referral in a month is accept-and-void (tagged, no payout)", () => {
    const result = computeReferralOutcome({
      ...base,
      referrerNewReferralsThisMonth: 5,
      firstOrderCompletedAt: new Date(NOW - 3 * DAY).toISOString(),
      firstOrderFoodSubtotalPreDiscountCents: 22000,
      rules: REFERRAL_CONFIG,
    });
    expect(result.outcome).toBe("accept_and_void");
    expect(result.payoutCents).toBe(0);
    expect(result.voidReason).toBe("referrer_monthly_cap_reached");
  });
});

describe("anti-abuse fingerprints (keyed HMAC-SHA256)", () => {
  it("is deterministic, normalized, and keyed (not an unsalted hash)", () => {
    const a = fingerprintInstrument({ methodType: "card", provider: "paystack", rawValue: "4084 0840 8408 4081" });
    const b = fingerprintInstrument({ methodType: "card", provider: "paystack", rawValue: "4084084084084081" });
    expect(a.hmac).toBe(b.hmac);
    expect(a.keyVersion).toBe(1);
    const c = fingerprintInstrument({ methodType: "card", provider: "paystack", rawValue: "4111111111111111" });
    expect(c.hmac).not.toBe(a.hmac);
  });

  it("different instrument types never collide", () => {
    const card = fingerprintInstrument({ methodType: "card", provider: "paystack", rawValue: "12345678" });
    const bank = fingerprintInstrument({ methodType: "bank_account", provider: "paystack", rawValue: "12345678" });
    expect(bank.hmac).not.toBe(card.hmac);
  });
});

describe("abuse decisions never block ordinary ordering", () => {
  it("allows unique instruments", () => {
    const d = decideAbuseCheck({
      userId: "u1",
      subjectType: "welcome_credit",
      fingerprint: fingerprintInstrument({ methodType: "card", provider: "paystack", rawValue: "1" }),
      otherUsersWithSameInstrument: [],
    });
    expect(d.decision).toBe("allow");
  });

  it("flags shared instruments for review, blocks credits only — never ordering", () => {
    const fp = fingerprintInstrument({ methodType: "card", provider: "paystack", rawValue: "shared" });
    const review = decideAbuseCheck({ userId: "u1", subjectType: "welcome_credit", fingerprint: fp, otherUsersWithSameInstrument: ["u2"] });
    expect(review.decision).toBe("review");
    const blocked = decideAbuseCheck({
      userId: "u1",
      subjectType: "referral",
      fingerprint: fp,
      otherUsersWithSameInstrument: ["u2", "u3", "u4"],
    });
    expect(blocked.decision).toBe("block_credits_only");
    expect(blocked.reasonCode).toBe("instrument_shared_widely");
  });
});
