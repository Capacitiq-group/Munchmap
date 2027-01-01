import { describe, expect, it } from "vitest";

import {
  buildPaystackSplits,
  computeOrderFees,
  computeSettlement,
  PAYSTACK_BEARER_TYPE,
  recordActualPaystackFee,
  SettlementError,
} from "../src/index.js"
import { ZA_MARKET_CONFIG } from "../src/market-config.js";

function marketplaceFees(participantCents: number, deliveryCents: number, discount = 0) {
  return computeOrderFees({
    channel: "MARKETPLACE_DELIVERY",
    isGroupOrder: false,
    participants: [{ participantId: "p1", preDiscountFoodSubtotalCents: participantCents }],
    deliveryCents,
    orderDiscountCents: discount,
  }, ZA_MARKET_CONFIG);
}

describe("computeSettlement — delivery modes", () => {
  it("Uber Direct: NUMO collects delivery in its share; Uber is not a subaccount", () => {
    const fees = marketplaceFees(28500, 1200);
    const result = computeSettlement({
      fees,
      deliveryMode: "UBER_DIRECT",
      paymentCollectedBy: "NUMO_PAYSTACK",
    });
    expect(result.restaurantReceivableCents).toBe(28500);
    expect(result.numoReceivableCents).toBe(1200);
    expect(result.customerPayableCents).toBe(29700);
    expect(result.paystackSplit).toEqual({
      bearerType: "all-proportional",
      subaccountAmountCents: 28500,
      mainAccountAmountCents: 1200,
      chargeCents: 29700,
    });
  });

  it("Restaurant courier: delivery is included in the restaurant share", () => {
    const fees = marketplaceFees(28500, 1200);
    const result = computeSettlement({
      fees,
      deliveryMode: "RESTAURANT_COURIER",
      paymentCollectedBy: "NUMO_PAYSTACK",
    });
    expect(result.restaurantReceivableCents).toBe(28500 + 1200);
    expect(result.numoReceivableCents).toBe(0);
    expect(result.paystackSplit!.subaccountAmountCents).toBe(29700);
    expect(result.paystackSplit!.mainAccountAmountCents).toBe(0);
  });

  it("Collection: no delivery allowed", () => {
    const fees = computeOrderFees({
      channel: "MARKETPLACE_COLLECTION",
      isGroupOrder: false,
      participants: [{ participantId: "p1", preDiscountFoodSubtotalCents: 5500 }],
    }, ZA_MARKET_CONFIG);
    const result = computeSettlement({
      fees,
      deliveryMode: "COLLECTION",
      paymentCollectedBy: "NUMO_PAYSTACK",
    });
    expect(result.customerPayableCents).toBe(5500 + 600); // low-order fee applies
    expect(() =>
      computeSettlement({
        fees: marketplaceFees(5500, 1200),
        deliveryMode: "COLLECTION",
        paymentCollectedBy: "NUMO_PAYSTACK",
      }),
    ).toThrow(SettlementError);
  });
});

describe("computeSettlement — Numo Credits as payment method", () => {
  it("credits reduce the Paystack charge, never the fee basis", () => {
    // R55 food + R12 Uber delivery + R6 low-order fee = R73 total.
    const fees = marketplaceFees(5500, 1200);
    const result = computeSettlement({
      fees,
      deliveryMode: "UBER_DIRECT",
      paymentCollectedBy: "NUMO_PAYSTACK",
      creditsAppliedCents: 2000, // R20 credits tender
    });
    expect(result.customerPayableCents).toBe(7300 - 2000);
    // restaurant receivable R55 fits inside the R53 card charge -> capped,
    // NUMO owes the remainder outside Paystack (no wallet).
    expect(result.paystackSplit!.chargeCents).toBe(5300);
    expect(result.paystackSplit!.subaccountAmountCents).toBe(5300);
    expect(result.paystackSplit!.mainAccountAmountCents).toBe(0);
    expect(result.warnings.join(" ")).toMatch(/no wallet/);
  });

  it("partial credits leave both shares funded normally", () => {
    const fees = marketplaceFees(28500, 1200);
    const result = computeSettlement({
      fees,
      deliveryMode: "UBER_DIRECT",
      paymentCollectedBy: "NUMO_PAYSTACK",
      creditsAppliedCents: 500,
    });
    expect(result.paystackSplit!.chargeCents).toBe(29200);
    expect(result.paystackSplit!.subaccountAmountCents).toBe(28500);
    expect(result.paystackSplit!.mainAccountAmountCents).toBe(700);
    expect(result.numoReceivableCents).toBe(1200);
  });

  it("rejects credits exceeding the order total", () => {
    const fees = marketplaceFees(5500, 1200);
    expect(() =>
      computeSettlement({
        fees,
        deliveryMode: "UBER_DIRECT",
        paymentCollectedBy: "NUMO_PAYSTACK",
        creditsAppliedCents: 99999,
      }),
    ).toThrow(SettlementError);
  });
});

describe("computeSettlement — pay-at-till", () => {
  it("produces no split, no fees, and requires a till method", () => {
    const fees = computeOrderFees({
      channel: "QR_TABLE",
      isGroupOrder: false,
      participants: [{ participantId: "p1", preDiscountFoodSubtotalCents: 28500 }],
    }, ZA_MARKET_CONFIG);
    const result = computeSettlement({
      fees,
      deliveryMode: "COLLECTION",
      paymentCollectedBy: "RESTAURANT_COUNTER",
      tillMethod: "till_cash",
    });
    expect(result.paystackSplit).toBeNull();
    expect(result.numoReceivableCents).toBe(0);
    expect(result.customerPayableCents).toBe(28500);
    expect(result.tillMethod).toBe("till_cash");
    expect(result.warnings.join(" ")).toMatch(/no fee ledger/);
    expect(() =>
      computeSettlement({
        fees,
        deliveryMode: "COLLECTION",
        paymentCollectedBy: "RESTAURANT_COUNTER",
      }),
    ).toThrow(/till method/i);
  });

  it("accepts all four till methods", () => {
    const fees = computeOrderFees({
      channel: "COUNTER",
      isGroupOrder: false,
      participants: [{ participantId: "p1", preDiscountFoodSubtotalCents: 10000 }],
    }, ZA_MARKET_CONFIG);
    for (const tillMethod of ["till_cash", "till_card", "till_wallet", "till_other"] as const) {
      const result = computeSettlement({
        fees,
        deliveryMode: "COLLECTION",
        paymentCollectedBy: "RESTAURANT_COUNTER",
        tillMethod,
      });
      expect(result.tillMethod).toBe(tillMethod);
    }
  });
});

describe("actual Paystack fee allocation (all-proportional)", () => {
  it("bearer type is all-proportional", () => {
    expect(PAYSTACK_BEARER_TYPE).toBe("all-proportional");
  });

  it("allocates the actual fee proportionally, remainder to the larger share", () => {
    const split = {
      bearerType: PAYSTACK_BEARER_TYPE,
      subaccountAmountCents: 28500,
      mainAccountAmountCents: 1200,
      chargeCents: 29700,
    };
    const { paystackFeeRecordedCents, paystackFeeAllocation } = recordActualPaystackFee(split, 890);
    expect(paystackFeeRecordedCents).toBe(890);
    // exact: restaurant 854.04 -> floor 854; main 35.96 -> floor 35; leftover 1
    // cent goes to the larger share (restaurant) -> 855 / 35
    expect(paystackFeeAllocation!.restaurantBearerCents).toBe(855);
    expect(paystackFeeAllocation!.numoBearerCents).toBe(35);
  });

  it("gives the fee remainder to the main account on a tie", () => {
    const split = {
      bearerType: PAYSTACK_BEARER_TYPE,
      subaccountAmountCents: 1150,
      mainAccountAmountCents: 1150,
      chargeCents: 2300,
    };
    const { paystackFeeAllocation } = recordActualPaystackFee(split, 67);
    expect(paystackFeeAllocation!.restaurantBearerCents).toBe(33);
    expect(paystackFeeAllocation!.numoBearerCents).toBe(34);
  });

  it("restaurant bears 100% when the main-account share is zero (in-restaurant NUMO-processed payments)", () => {
    const split = {
      bearerType: PAYSTACK_BEARER_TYPE,
      subaccountAmountCents: 28500,
      mainAccountAmountCents: 0,
      chargeCents: 28500,
    };
    const { paystackFeeAllocation } = recordActualPaystackFee(split, 855);
    expect(paystackFeeAllocation!.restaurantBearerCents).toBe(855);
    expect(paystackFeeAllocation!.numoBearerCents).toBe(0);
  });

  it("never hardcodes 2.9% + R1: any integer fee amount is accepted verbatim", () => {
    const split = {
      bearerType: PAYSTACK_BEARER_TYPE,
      subaccountAmountCents: 28500,
      mainAccountAmountCents: 1200,
      chargeCents: 29700,
    };
    // An un usual fee (e.g. a promoprice) must still be recorded exactly.
    expect(recordActualPaystackFee(split, 1).paystackFeeRecordedCents).toBe(1);
    expect(recordActualPaystackFee(split, 12345).paystackFeeRecordedCents).toBe(12345);
  });
});

describe("buildPaystackSplits", () => {
  it("builds the subaccount split for the restaurant share", () => {
    const split = {
      bearerType: PAYSTACK_BEARER_TYPE,
      subaccountAmountCents: 28500,
      mainAccountAmountCents: 1200,
      chargeCents: 29700,
    };
    expect(buildPaystackSplits(split, "ACCT_rest123")).toEqual([
      { subaccount: "ACCT_rest123", amount: 28500 },
    ]);
  });

  it("returns no splits when the restaurant share is zero", () => {
    const split = {
      bearerType: PAYSTACK_BEARER_TYPE,
      subaccountAmountCents: 0,
      mainAccountAmountCents: 1800,
      chargeCents: 1800,
    };
    expect(buildPaystackSplits(split, "ACCT_rest123")).toEqual([]);
  });

  it("requires a subaccount code when a restaurant share exists", () => {
    const split = {
      bearerType: PAYSTACK_BEARER_TYPE,
      subaccountAmountCents: 28500,
      mainAccountAmountCents: 1200,
      chargeCents: 29700,
    };
    expect(() => buildPaystackSplits(split, "")).toThrow(/subaccount/);
  });
});
