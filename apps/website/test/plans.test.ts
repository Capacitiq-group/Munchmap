/** Locked pricing + Product/Offer JSON-LD (lib/plans.ts). */
import { describe, expect, it } from "vitest";
import { LOCKED_PLAN_ASSURANCES, planOfferJsonLd, PLANS } from "../src/lib/plans";

describe("locked pricing", () => {
  it("ships exactly the agreed plans and assurances", () => {
    expect(PLANS.map((p) => p.id)).toEqual(["starter", "growth", "business"]);
    expect(PLANS.map((p) => p.randsPerMonth)).toEqual([399, 799, 1499]);
    expect(PLANS.map((p) => p.availability)).toEqual(["available", "coming_soon", "coming_soon"]);
    expect(LOCKED_PLAN_ASSURANCES).toContain("0% food commission on every plan");
    expect(LOCKED_PLAN_ASSURANCES).toContain("No setup fee");
  });
});

describe("planOfferJsonLd", () => {
  it("emits a ZAR Product/Offer — InStock for live plans, PreOrder for coming-soon", () => {
    const starter = planOfferJsonLd(PLANS[0]!, "https://numo.co.za") as {
      "@type": string;
      offers: { price: string; priceCurrency: string; availability: string };
    };
    expect(starter["@type"]).toBe("Product");
    expect(starter.offers.price).toBe("399.00");
    expect(starter.offers.priceCurrency).toBe("ZAR");
    expect(starter.offers.availability).toBe("https://schema.org/InStock");

    const growth = planOfferJsonLd(PLANS[1]!, "https://numo.co.za") as {
      offers: { availability: string };
    };
    expect(growth.offers.availability).toBe("https://schema.org/PreOrder");
  });
});
