import { describe, expect, it } from "vitest";
import {
  buildPromotionPayload,
  formatPercentFromBps,
  ITEM_LEVEL_PROMO_NOTE,
  PER_CUSTOMER_LIMIT_NOTE,
  PROMOTION_TYPE_LABELS,
} from "../promotions-logic.js";

describe("promotion payload builder (honesty contract)", () => {
  it("exposes exactly two types with honest labels", () => {
    expect(Object.keys(PROMOTION_TYPE_LABELS).sort()).toEqual(["fixed", "percentage"]);
    expect(PROMOTION_TYPE_LABELS.percentage).toBe("Percent off");
    expect(PROMOTION_TYPE_LABELS.fixed).toBe("Fixed off");
  });

  it("carries the item-level and per-customer honesty notes", () => {
    expect(ITEM_LEVEL_PROMO_NOTE).toContain("coming later");
    expect(PER_CUSTOMER_LIMIT_NOTE).toContain("Recorded only");
    expect(PER_CUSTOMER_LIMIT_NOTE).toContain("vouchers");
  });

  it("builds a percent-off payload in basis points", () => {
    const result = buildPromotionPayload({
      name: "Winter special",
      code: "winter10",
      discountType: "percentage",
      percent: 10,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.payload.discount_type).toBe("percentage");
      expect(result.payload.percentage_bps).toBe(1000);
      expect(result.payload.status).toBe("active");
    }
  });

  it("builds a fixed-off payload in integer cents", () => {
    const result = buildPromotionPayload({
      name: "R25 off",
      code: "R25OFF",
      discountType: "fixed",
      fixedRands: "25.5",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.payload.fixed_amount_cents).toBe(2550);
      expect(result.payload.percentage_bps).toBe(0);
    }
  });

  it("refuses any type outside percent/fixed (no silent coercion)", () => {
    const result = buildPromotionPayload({
      name: "BOGO",
      code: "BOGO1",
      discountType: "bogo",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("Percent off and Fixed off");
  });

  it("enforces the code format and name length", () => {
    expect(buildPromotionPayload({ name: "A", code: "CODE1", discountType: "percentage", percent: 10 }).ok).toBe(false);
    expect(buildPromotionPayload({ name: "Valid name", code: "ab", discountType: "percentage", percent: 10 }).ok).toBe(false);
    expect(buildPromotionPayload({ name: "Valid name", code: "HAS SPACE", discountType: "percentage", percent: 10 }).ok).toBe(false);
    expect(buildPromotionPayload({ name: "Valid name", code: "lower-cased", discountType: "percentage", percent: 10 }).ok).toBe(false);
  });

  it("bounds the percent value", () => {
    expect(buildPromotionPayload({ name: "Name", code: "CODE1", discountType: "percentage", percent: 0 }).ok).toBe(false);
    expect(buildPromotionPayload({ name: "Name", code: "CODE1", discountType: "percentage", percent: 101 }).ok).toBe(false);
    expect(buildPromotionPayload({ name: "Name", code: "CODE1", discountType: "percentage", percent: 100 }).ok).toBe(true);
  });

  it("records per_customer_limit without pretending it enforces", () => {
    const result = buildPromotionPayload({
      name: "Limited",
      code: "LIMIT1",
      discountType: "fixed",
      fixedRands: 10,
      perCustomerLimit: 3,
      usageLimit: 100,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.payload.per_customer_limit).toBe(3);
      expect(result.payload.usage_limit).toBe(100);
    }
  });

  it("defaults limits to 0 (unlimited) and rejects negatives", () => {
    const result = buildPromotionPayload({
      name: "Defaults",
      code: "DEF123",
      discountType: "percentage",
      percent: 5,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.payload.usage_limit).toBe(0);
      expect(result.payload.per_customer_limit).toBe(0);
      expect(result.payload.min_food_subtotal_cents).toBe(0);
    }
    expect(
      buildPromotionPayload({ name: "N", code: "CODE1", discountType: "fixed", fixedRands: 5, perCustomerLimit: -1 }).ok,
    ).toBe(false);
  });
});

describe("formatPercentFromBps", () => {
  it("renders whole and fractional percents", () => {
    expect(formatPercentFromBps(1000)).toBe("10%");
    expect(formatPercentFromBps(1250)).toBe("12.5%");
    expect(formatPercentFromBps(0)).toBe("0%");
  });
});
