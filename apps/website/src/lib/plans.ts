/**
 * LOCKED pricing (do not invent numbers): Starter R399/month is available
 * now; Growth R799 and Business R1,499 are coming soon. Every plan has 0%
 * food commission, no individual service fee and no setup fee — plans
 * differ by software features, never by fees.
 */

export interface Plan {
  id: "starter" | "growth" | "business";
  name: string;
  /** Whole rands per month (display) — kept as a plain integer. */
  randsPerMonth: number;
  availability: "available" | "coming_soon";
  blurb: string;
  features: string[];
}

export const PLANS: Plan[] = [
  {
    id: "starter",
    name: "Starter",
    randsPerMonth: 399,
    availability: "available",
    blurb: "Everything a kitchen needs to take orders on NUMO — live now.",
    features: [
      "Menu management",
      "Live order queue + kitchen display",
      "Collection orders (0% commission)",
      "Counter / QR ordering",
      "Mini-website (4 templates)",
      "Busy Mode honesty controls",
      "Reviews",
    ],
  },
  {
    id: "growth",
    name: "Growth",
    randsPerMonth: 799,
    availability: "coming_soon",
    blurb: "For busy kitchens that want deeper dine-in and group tooling.",
    features: [
      "Everything in Starter",
      "QR table / dine-in service",
      "Group orders",
      "Advanced order analytics",
    ],
  },
  {
    id: "business",
    name: "Business",
    randsPerMonth: 1499,
    availability: "coming_soon",
    blurb: "Multi-location brands and franchises.",
    features: [
      "Everything in Growth",
      "Multi-location management",
      "Priority support",
    ],
  },
];

export const LOCKED_PLAN_ASSURANCES = [
  "0% food commission on every plan",
  "No individual service fee — customers pay in-store prices",
  "No setup fee",
  "Restaurants keep 100% of food revenue",
] as const;

/** Schema.org Product + Offer for a plan (ZAR decimal price string). */
export function planOfferJsonLd(plan: Plan, origin: string): Record<string, unknown> {
  const base = origin.replace(/\/$/, "");
  const availability =
    plan.availability === "available"
      ? "https://schema.org/InStock"
      : "https://schema.org/PreOrder";
  return {
    "@type": "Product",
    name: `NUMO ${plan.name} plan`,
    description: plan.blurb,
    url: `${base}/pricing`,
    brand: { "@type": "Brand", name: "NUMO" },
    offers: {
      "@type": "Offer",
      price: plan.randsPerMonth.toFixed(2),
      priceCurrency: "ZAR",
      availability,
      url: `${base}/pricing`,
      priceSpecification: {
        "@type": "UnitPriceSpecification",
        price: plan.randsPerMonth.toFixed(2),
        priceCurrency: "ZAR",
        unitText: "month",
        billingIncrement: 1,
      },
    },
  };
}
