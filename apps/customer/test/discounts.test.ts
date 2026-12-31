import { describe, expect, it } from "vitest";
import {
  applyDiscountSelection,
  toOrderDiscountInputs,
  wouldStackDiscounts,
  type DiscountSelection,
} from "../src/lib/discounts";

describe("one-discount rule", () => {
  it("selecting a code clears credits", () => {
    const credits: DiscountSelection = { source: "credits", creditsAppliedCents: 2500 };
    const next = applyDiscountSelection(credits, { source: "code", code: "TUESDAY10" });
    expect(next).toEqual({ source: "code", code: "TUESDAY10" });
    expect(toOrderDiscountInputs(next).creditsToApplyCents).toBeUndefined();
    expect(toOrderDiscountInputs(next).discountCode).toBe("TUESDAY10");
  });

  it("enabling credits clears a typed code", () => {
    const code: DiscountSelection = { source: "code", code: "TUESDAY10" };
    const next = applyDiscountSelection(code, { source: "credits", creditsAppliedCents: 5000 });
    expect(next).toEqual({ source: "credits", creditsAppliedCents: 5000 });
    expect(toOrderDiscountInputs(next).discountCode).toBeUndefined();
    expect(toOrderDiscountInputs(next).creditsToApplyCents).toBe(5000);
  });

  it("treats an empty/whitespace code as no discount", () => {
    expect(applyDiscountSelection({ source: "none" }, { source: "code", code: "   " })).toEqual({ source: "none" });
  });

  it("clamps negative or fractional credit amounts to none", () => {
    const next = applyDiscountSelection({ source: "none" }, { source: "credits", creditsAppliedCents: -5 });
    expect(next).toEqual({ source: "none" });
  });

  it("wouldStackDiscounts flags the impossible combination only", () => {
    const code: DiscountSelection = { source: "code", code: "X" };
    const credits: DiscountSelection = { source: "credits", creditsAppliedCents: 100 };
    expect(wouldStackDiscounts(code, credits)).toBe(true);
    expect(wouldStackDiscounts(credits, code)).toBe(true);
    expect(wouldStackDiscounts(code, { source: "none" })).toBe(false);
    expect(wouldStackDiscounts(code, code)).toBe(false);
    expect(wouldStackDiscounts(credits, credits)).toBe(false);
  });

  it("clearing one source returns none and maps to no server inputs", () => {
    const cleared = applyDiscountSelection({ source: "code", code: "X" }, { source: "none" });
    expect(cleared).toEqual({ source: "none" });
    expect(toOrderDiscountInputs(cleared)).toEqual({});
  });
});
