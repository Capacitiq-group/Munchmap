import { describe, expect, it } from "vitest";

import {
  computeOrderFees,
  coordinationFeeForParticipant,
  COORDINATION_FEE_TIERS,
  FeeEngineError,
  formatZar,
  isInRestaurantChannel,
  isMarketplaceChannel,
  LOW_ORDER_FEE_CENTS,
  lowOrderFeeForOrder,
  LOW_ORDER_FEE_THRESHOLD_CENTS,
} from "../src/index.js"
import { ZA_MARKET_CONFIG } from "../src/market-config.js";

describe("coordination fee tiers", () => {
  it("charges R3 below R80", () => {
    expect(coordinationFeeForParticipant(7999)).toBe(COORDINATION_FEE_TIERS.BELOW_R80_CENTS);
    expect(coordinationFeeForParticipant(0)).toBe(300);
  });

  it("charges R4 for R80 to R120 inclusive", () => {
    expect(coordinationFeeForParticipant(8000)).toBe(COORDINATION_FEE_TIERS.R80_TO_R120_CENTS);
    expect(coordinationFeeForParticipant(12000)).toBe(COORDINATION_FEE_TIERS.R80_TO_R120_CENTS);
  });

  it("charges R5 above R120", () => {
    expect(coordinationFeeForParticipant(12001)).toBe(COORDINATION_FEE_TIERS.ABOVE_R120_CENTS);
    expect(coordinationFeeForParticipant(28500)).toBe(COORDINATION_FEE_TIERS.ABOVE_R120_CENTS);
  });

  it("rejects negative or fractional subtotals", () => {
    expect(() => coordinationFeeForParticipant(-1)).toThrow();
    expect(() => coordinationFeeForParticipant(123.45)).toThrow();
  });
});

describe("low-order fee", () => {
  it("charges R6 when the consolidated food subtotal is below R70", () => {
    expect(lowOrderFeeForOrder(6999)).toBe(LOW_ORDER_FEE_CENTS);
    expect(LOW_ORDER_FEE_CENTS).toBe(600);
  });

  it("charges nothing at exactly R70 and above", () => {
    expect(lowOrderFeeForOrder(LOW_ORDER_FEE_THRESHOLD_CENTS)).toBe(0);
    expect(lowOrderFeeForOrder(7001)).toBe(0);
  });

  it("ignores delivery entirely (delivery excluded from the fee basis)", () => {
    // R65 food + R50 delivery: the fee looks only at food.
    expect(lowOrderFeeForOrder(6500)).toBe(600);
  });
});

describe("channel helpers", () => {
  it("classifies marketplace channels", () => {
    expect(isMarketplaceChannel("MARKETPLACE_DELIVERY")).toBe(true);
    expect(isMarketplaceChannel("MARKETPLACE_COLLECTION")).toBe(true);
    expect(isMarketplaceChannel("QR_TABLE")).toBe(false);
    expect(isMarketplaceChannel("CATERING")).toBe(false);
  });

  it("classifies in-restaurant channels", () => {
    for (const ch of ["QR_TABLE", "DINE_IN", "COUNTER", "WAITER"] as const) {
      expect(isInRestaurantChannel(ch)).toBe(true);
    }
    expect(isInRestaurantChannel("MARKETPLACE_DELIVERY")).toBe(false);
  });
});

describe("computeOrderFees — worked examples from the brief", () => {
  it("R285 food + R12 delivery, individual marketplace delivery order: no fees", () => {
    const result = computeOrderFees({
      channel: "MARKETPLACE_DELIVERY",
      isGroupOrder: false,
      participants: [{ participantId: "p1", preDiscountFoodSubtotalCents: 28500 }],
      deliveryCents: 1200,
    }, ZA_MARKET_CONFIG);
    expect(result.totals.lowOrderFeeCents).toBe(0);
    expect(result.totals.coordinationFeeTotalCents).toBe(0);
    expect(result.totals.feesTotalCents).toBe(0);
    expect(result.totals.orderTotalCents).toBe(28500 + 1200);
    // explicit zero audit lines only
    const charged = result.feeLines.filter((l) => l.charged);
    expect(charged).toHaveLength(0);
  });

  it("R55 food + R12 delivery, individual marketplace order: R6 low-order fee, non-refundable", () => {
    const result = computeOrderFees({
      channel: "MARKETPLACE_DELIVERY",
      isGroupOrder: false,
      participants: [{ participantId: "p1", preDiscountFoodSubtotalCents: 5500 }],
      deliveryCents: 1200,
    }, ZA_MARKET_CONFIG);
    expect(result.totals.lowOrderFeeCents).toBe(600);
    expect(result.totals.orderTotalCents).toBe(5500 + 1200 + 600);
    const lowOrder = result.feeLines.find((l) => l.identifier === "LOW_ORDER_FEE")!;
    expect(lowOrder.amountCents).toBe(600);
    expect(lowOrder.refundable).toBe(false);
    expect(lowOrder.belongsTo).toBe("NUMO");
    expect(lowOrder.basis).toContain("delivery excluded");
  });

  it("uses the POST-discount food subtotal for the low-order fee", () => {
    // R75 food with R10 discount -> R65 post-discount -> fee applies.
    const discounted = computeOrderFees({
      channel: "MARKETPLACE_DELIVERY",
      isGroupOrder: false,
      participants: [{ participantId: "p1", preDiscountFoodSubtotalCents: 7500 }],
      orderDiscountCents: 1000,
    }, ZA_MARKET_CONFIG);
    expect(discounted.totals.lowOrderFeeCents).toBe(600);

    // R80 food with R10 discount -> R70 post-discount -> boundary, no fee.
    const atBoundary = computeOrderFees({
      channel: "MARKETPLACE_DELIVERY",
      isGroupOrder: false,
      participants: [{ participantId: "p1", preDiscountFoodSubtotalCents: 8000 }],
      orderDiscountCents: 1000,
    }, ZA_MARKET_CONFIG);
    expect(atBoundary.totals.lowOrderFeeCents).toBe(0);
  });

  it("group order R285 + R55 participants: coordination R5 + R3, no low-order fee", () => {
    const result = computeOrderFees({
      channel: "MARKETPLACE_DELIVERY",
      isGroupOrder: true,
      participants: [
        { participantId: "champion", preDiscountFoodSubtotalCents: 28500 },
        { participantId: "p2", preDiscountFoodSubtotalCents: 5500 },
      ],
    }, ZA_MARKET_CONFIG);
    expect(result.totals.coordinationFeeTotalCents).toBe(500 + 300);
    expect(result.totals.lowOrderFeeCents).toBe(0); // consolidated R340 >= R70
    expect(result.totals.feesTotalCents).toBe(800);
    expect(result.participantFees).toEqual([
      expect.objectContaining({ participantId: "champion", coordinationFeeCents: 500 }),
      expect.objectContaining({ participantId: "p2", coordinationFeeCents: 300 }),
    ]);
    // one coordination fee line per participant
    const coordLines = result.feeLines.filter(
      (l) => l.identifier === "GROUP_ORDER_COORDINATION_FEE",
    );
    expect(coordLines).toHaveLength(2);
    expect(coordLines.every((l) => l.participantId)).toBe(true);
  });

  it("group order with a discount allocates proportionally and tiers on post-discount subtotals", () => {
    // P1 R150, P2 R60, discount R50 -> post-discount R114.28 / R45.72
    const result = computeOrderFees({
      channel: "MARKETPLACE_DELIVERY",
      isGroupOrder: true,
      participants: [
        { participantId: "p1", preDiscountFoodSubtotalCents: 15000 },
        { participantId: "p2", preDiscountFoodSubtotalCents: 6000 },
      ],
      orderDiscountCents: 5000,
      deliveryCents: 1500,
    }, ZA_MARKET_CONFIG);
    const [p1, p2] = result.participantFees;
    expect(p1!.postDiscountFoodSubtotalCents).toBe(11428); // R4 tier
    expect(p2!.postDiscountFoodSubtotalCents).toBe(4572); // R3 tier
    expect(p1!.coordinationFeeCents).toBe(400);
    expect(p2!.coordinationFeeCents).toBe(300);
    expect(result.totals.discountTotalCents).toBe(5000);
    expect(result.totals.foodSubtotalPostDiscountCents).toBe(16000);
    expect(result.totals.orderTotalCents).toBe(16000 + 1500 + 700);
  });

  it("charges ONE low-order fee per group order, not per participant", () => {
    const result = computeOrderFees({
      channel: "MARKETPLACE_DELIVERY",
      isGroupOrder: true,
      participants: [
        { participantId: "a", preDiscountFoodSubtotalCents: 3000 },
        { participantId: "b", preDiscountFoodSubtotalCents: 2000 },
        { participantId: "c", preDiscountFoodSubtotalCents: 1000 },
      ],
    }, ZA_MARKET_CONFIG);
    const lowOrderLines = result.feeLines.filter((l) => l.identifier === "LOW_ORDER_FEE");
    expect(lowOrderLines).toHaveLength(1);
    expect(result.totals.lowOrderFeeCents).toBe(600);
    expect(result.totals.foodSubtotalPostDiscountCents).toBe(6000);
  });

  it("coordination fee is charged ONLY on group orders", () => {
    const solo = computeOrderFees({
      channel: "MARKETPLACE_DELIVERY",
      isGroupOrder: false,
      participants: [{ participantId: "p1", preDiscountFoodSubtotalCents: 28500 }],
    }, ZA_MARKET_CONFIG);
    expect(solo.totals.coordinationFeeTotalCents).toBe(0);
    expect(
      solo.feeLines.filter((l) => l.identifier === "GROUP_ORDER_COORDINATION_FEE"),
    ).toHaveLength(0);
  });
});

describe("computeOrderFees — zero commission and in-restaurant channels", () => {
  it("always emits RESTAURANT_COMMISSION and INDIVIDUAL_SERVICE_FEE as zero audit lines", () => {
    const result = computeOrderFees({
      channel: "MARKETPLACE_DELIVERY",
      isGroupOrder: true,
      participants: [{ participantId: "p1", preDiscountFoodSubtotalCents: 28500 }],
    }, ZA_MARKET_CONFIG);
    const commission = result.feeLines.find((l) => l.identifier === "RESTAURANT_COMMISSION")!;
    expect(commission.amountCents).toBe(0);
    expect(commission.charged).toBe(false);
    expect(result.totals.commissionCents).toBe(0);
    const serviceFee = result.feeLines.find((l) => l.identifier === "INDIVIDUAL_SERVICE_FEE")!;
    expect(serviceFee.amountCents).toBe(0);
    expect(serviceFee.charged).toBe(false);
    expect(result.totals.individualServiceFeeCents).toBe(0);
  });

  it("in-restaurant channels carry zero platform fees (no low-order, no coordination)", () => {
    for (const channel of ["QR_TABLE", "DINE_IN", "COUNTER", "WAITER"] as const) {
      const result = computeOrderFees({
        channel,
        isGroupOrder: true, // even group orders at the table carry no platform fee
        participants: [{ participantId: "p1", preDiscountFoodSubtotalCents: 5500 }],
      }, ZA_MARKET_CONFIG);
      expect(result.context.platformFeesApplicable).toBe(false);
      expect(result.totals.feesTotalCents).toBe(0);
      expect(result.totals.lowOrderFeeCents).toBe(0);
      expect(result.totals.coordinationFeeTotalCents).toBe(0);
      const chargedLines = result.feeLines.filter((l) => l.charged);
      expect(chargedLines).toHaveLength(0);
    }
  });

  it("CATERING (reserved) carries no platform fee", () => {
    const result = computeOrderFees({
      channel: "CATERING",
      isGroupOrder: false,
      participants: [{ participantId: "p1", preDiscountFoodSubtotalCents: 250000 }],
    }, ZA_MARKET_CONFIG);
    expect(result.totals.feesTotalCents).toBe(0);
    expect(
      result.feeLines.filter((l) => l.identifier === "GROUP_ORDER_COORDINATION_FEE"),
    ).toHaveLength(0);
  });
});

describe("computeOrderFees — validation and determinism", () => {
  it("rejects unknown channels, empty participants, negative delivery and fractional cents", () => {
    expect(() =>
      computeOrderFees({
        channel: "TELEPATHY" as never,
        isGroupOrder: false,
        participants: [{ participantId: "p", preDiscountFoodSubtotalCents: 1000 }],
      }, ZA_MARKET_CONFIG),
    ).toThrow(FeeEngineError);
    expect(() =>
      computeOrderFees({
        channel: "MARKETPLACE_DELIVERY",
        isGroupOrder: false,
        participants: [],
      }, ZA_MARKET_CONFIG),
    ).toThrow(FeeEngineError);
    expect(() =>
      computeOrderFees({
        channel: "MARKETPLACE_DELIVERY",
        isGroupOrder: false,
        participants: [{ participantId: "p", preDiscountFoodSubtotalCents: 1000 }],
        deliveryCents: -5,
      }, ZA_MARKET_CONFIG),
    ).toThrow(/non-negative integer/);
    expect(() =>
      computeOrderFees({
        channel: "MARKETPLACE_DELIVERY",
        isGroupOrder: false,
        participants: [{ participantId: "p", preDiscountFoodSubtotalCents: 1000.5 }],
      }, ZA_MARKET_CONFIG),
    ).toThrow();
  });

  it("is deterministic — identical inputs produce identical JSON", () => {
    const input = {
      channel: "MARKETPLACE_DELIVERY" as const,
      isGroupOrder: true,
      participants: [
        { participantId: "a", preDiscountFoodSubtotalCents: 12000 },
        { participantId: "b", preDiscountFoodSubtotalCents: 7700 },
      ],
      orderDiscountCents: 2500,
      deliveryCents: 1200,
    };
    expect(JSON.stringify(computeOrderFees(input, ZA_MARKET_CONFIG))).toBe(
      JSON.stringify(computeOrderFees(input, ZA_MARKET_CONFIG)),
    );
  });

  it("formats fee bases in ZAR for the ledger", () => {
    const result = computeOrderFees({
      channel: "MARKETPLACE_DELIVERY",
      isGroupOrder: false,
      participants: [{ participantId: "p1", preDiscountFoodSubtotalCents: 5500 }],
    }, ZA_MARKET_CONFIG);
    const lowOrder = result.feeLines.find((l) => l.identifier === "LOW_ORDER_FEE")!;
    expect(lowOrder.basis).toContain(formatZar(5500));
  });
});
