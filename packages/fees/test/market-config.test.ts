/** Iteration-10 §3 conformance: a fake XX market drives every output. */
import { describe, expect, it } from "vitest";
import { computeOrderFees } from "../src/engine.js";
import { coordinationFeeFromConfig, formatMoney, minorUnitExponent, ZA_MARKET_CONFIG, type MarketConfig } from "../src/market-config.js";

const XX_MARKET: MarketConfig = {
  ...ZA_MARKET_CONFIG,
  code: "XX",
  currency: "EUR",
  locale: "de-DE",
  timezone: "Europe/Berlin",
  default_tax_rate: 0.2,
  low_order_fee_threshold_minor: 9999,
  low_order_fee_amount_minor: 999,
  coordination_fee_tiers: [
    { up_to_minor: 10000, fee_minor: 100 },
    { up_to_minor: 20000, fee_minor: 200 },
    { up_to_minor: null, fee_minor: 300 },
  ],
  subscriptions: { ...ZA_MARKET_CONFIG.subscriptions, starter_minor: 25000 },
};

describe("market_config conformance (XX fake market)", () => {
  it("fee engine uses XX thresholds/tiers, not ZA literals", () => {
    // 9500c: ZA would be >= R70 (no fee); XX threshold 9999 -> fee applies
    const xx = computeOrderFees({
      channel: "MARKETPLACE_DELIVERY", isGroupOrder: false,
      participants: [{ participantId: "p", preDiscountFoodSubtotalCents: 9500 }],
    }, XX_MARKET);
    expect(xx.totals.lowOrderFeeCents).toBe(999);
    const za = computeOrderFees({
      channel: "MARKETPLACE_DELIVERY", isGroupOrder: false,
      participants: [{ participantId: "p", preDiscountFoodSubtotalCents: 9500 }],
    }, ZA_MARKET_CONFIG);
    expect(za.totals.lowOrderFeeCents).toBe(0);
    // coordination tiers: 15000c -> XX tier {up_to 20000} = 200; 25000c -> open tier 300
    const group = computeOrderFees({
      channel: "MARKETPLACE_DELIVERY", isGroupOrder: true,
      participants: [{ participantId: "p", preDiscountFoodSubtotalCents: 15000 }],
    }, XX_MARKET);
    expect(group.totals.coordinationFeeTotalCents).toBe(200);
    const groupHigh = computeOrderFees({
      channel: "MARKETPLACE_DELIVERY", isGroupOrder: true,
      participants: [{ participantId: "p", preDiscountFoodSubtotalCents: 25000 }],
    }, XX_MARKET);
    expect(groupHigh.totals.coordinationFeeTotalCents).toBe(300);
  });

  it("coordinationFeeFromConfig honours the tier table", () => {
    expect(coordinationFeeFromConfig(5000, XX_MARKET)).toBe(100);
    expect(coordinationFeeFromConfig(15000, XX_MARKET)).toBe(200);
    expect(coordinationFeeFromConfig(99999, XX_MARKET)).toBe(300);
  });

  it("Money formatting: ZAR 2 decimals, JPY 0, KWD 3", () => {
    expect(formatMoney(28500, ZA_MARKET_CONFIG)).toContain("285,00"); // en-ZA convention
    expect(minorUnitExponent("JPY")).toBe(0);
    expect(minorUnitExponent("KWD")).toBe(3);
    expect(formatMoney(1000, { currency: "JPY", locale: "ja-JP" })).toBe("￥1,000"); // JPY: 0 decimals
    // ar-KW renders with Arabic-Indic digits; assert 3-decimal grouping instead
    expect(formatMoney(1000, { currency: "KWD", locale: "en-KW" })).toContain("1.000");
  });

  it("mixed-currency arithmetic is refused", async () => {
    const { addMoney } = await import("../src/market-config.js");
    expect(() => addMoney({ amountMinor: 100, currency: "EUR" }, { amountMinor: 100, currency: "ZAR" })).toThrow(/mixed-currency/);
  });
});
