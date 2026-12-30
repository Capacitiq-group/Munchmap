import { describe, expect, it } from "vitest";

import {
  allocateGroupDiscount,
  allocateSingleDiscount,
  assertIntegerCents,
  assertNonNegativeCents,
  formatZar,
  MoneyError,
  toCents,
} from "../src/index.js";

describe("money helpers", () => {
  it("converts rand amounts to integer cents with round-half-up", () => {
    expect(toCents(285)).toBe(28500);
    expect(toCents(12.5)).toBe(1250);
    expect(toCents(0.005)).toBe(1);
    expect(toCents(55)).toBe(5500);
  });

  it("rejects non-finite rand amounts", () => {
    expect(() => toCents(Number.NaN)).toThrow(MoneyError);
    expect(() => toCents(Number.POSITIVE_INFINITY)).toThrow(MoneyError);
  });

  it("formats ZAR display strings", () => {
    expect(formatZar(28500)).toBe("R285.00");
    expect(formatZar(0)).toBe("R0.00");
    expect(formatZar(555)).toBe("R5.55");
    expect(formatZar(-550)).toBe("-R5.50");
  });

  it("rejects float cents everywhere", () => {
    expect(() => assertNonNegativeCents(600.5, "fee")).toThrow(MoneyError);
    expect(() => assertIntegerCents(Number.NaN, "x")).toThrow(MoneyError);
    expect(() => assertNonNegativeCents(-1, "x")).toThrow(MoneyError);
    expect(assertNonNegativeCents(600, "fee")).toBe(600);
  });
});

describe("allocateGroupDiscount", () => {
  it("allocates proportionally by pre-discount food subtotal with remainder to largest share", () => {
    // Brief worked example: participants R150 and R60, order discount R50.
    // floor(5000*15000/21000)=3571, floor(5000*6000/21000)=1428 -> sum 4999,
    // remainder 1 -> largest share (R150 participant) gets 3572.
    const lines = allocateGroupDiscount(
      [
        { participantId: "p1", preDiscountFoodSubtotalCents: 15000 },
        { participantId: "p2", preDiscountFoodSubtotalCents: 6000 },
      ],
      5000,
    );
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({
      participantId: "p1",
      discountAllocationCents: 3572,
      postDiscountFoodSubtotalCents: 15000 - 3572,
    });
    expect(lines[1]).toMatchObject({
      participantId: "p2",
      discountAllocationCents: 1428,
      postDiscountFoodSubtotalCents: 6000 - 1428,
    });
    const totalAllocated = lines.reduce((s, l) => s + l.discountAllocationCents, 0);
    expect(totalAllocated).toBe(5000);
  });

  it("rounds the largest remainder to the strictly largest share", () => {
    // 3 participants R100/R100/R1, discount R1.01 (101c):
    // floor(101*10000/20100)=50 each for the two large, floor(101*100/20100)=0
    // -> sum 100, remainder 1 -> largest share wins it.
    const lines = allocateGroupDiscount(
      [
        { participantId: "a", preDiscountFoodSubtotalCents: 10000 },
        { participantId: "b", preDiscountFoodSubtotalCents: 10000 },
        { participantId: "c", preDiscountFoodSubtotalCents: 100 },
      ],
      101,
    );
    expect(lines.map((l) => l.discountAllocationCents)).toEqual([51, 50, 0]);
  });

  it("breaks ties deterministically (first participant with the largest share)", () => {
    const lines = allocateGroupDiscount(
      [
        { participantId: "first", preDiscountFoodSubtotalCents: 5000 },
        { participantId: "second", preDiscountFoodSubtotalCents: 5000 },
      ],
      333,
    );
    expect(lines[0]!.discountAllocationCents).toBe(167);
    expect(lines[1]!.discountAllocationCents).toBe(166);
  });

  it("gives a single participant the whole discount", () => {
    const lines = allocateSingleDiscount("solo", 5500, 1000);
    expect(lines[0]!.discountAllocationCents).toBe(1000);
    expect(lines[0]!.postDiscountFoodSubtotalCents).toBe(4500);
  });

  it("returns zeros for a zero discount", () => {
    const lines = allocateGroupDiscount(
      [{ participantId: "p", preDiscountFoodSubtotalCents: 8000 }],
      0,
    );
    expect(lines[0]!.discountAllocationCents).toBe(0);
  });

  it("rejects a discount exceeding the food total, negative food, and discount with no participants", () => {
    expect(() =>
      allocateGroupDiscount([{ participantId: "p", preDiscountFoodSubtotalCents: 5000 }], 6000),
    ).toThrow(/exceeds/);
    expect(() =>
      allocateGroupDiscount([{ participantId: "p", preDiscountFoodSubtotalCents: -1 }], 100),
    ).toThrow(/negative/);
    expect(() => allocateGroupDiscount([], 100)).toThrow(/no participants/);
  });

  it("never loses a cent: allocations always sum to the discount", () => {
    for (let discount = 1; discount <= 5000; discount += 137) {
      const lines = allocateGroupDiscount(
        [
          { participantId: "a", preDiscountFoodSubtotalCents: 1700 },
          { participantId: "b", preDiscountFoodSubtotalCents: 28500 },
          { participantId: "c", preDiscountFoodSubtotalCents: 5500 },
        ],
        discount,
      );
      const sum = lines.reduce((s, l) => s + l.discountAllocationCents, 0);
      expect(sum).toBe(discount);
    }
  });
});
