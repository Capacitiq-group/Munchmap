import { describe, expect, it } from "vitest";

import {
  APPROVED_BRAND_TOKENS,
  menuItemImageLimit,
  validateProfile,
  type PublishProfileInput,
} from "../src/profiles/profile-service.js";
import {
  evaluateSubscriptionTimeline,
  planFeatures,
  isProposedPlan,
} from "../src/subscriptions/subscription-service.js";
import { toPublicRestaurant, generateOrderReference, generateCollectionReference, isRestaurantBusy } from "../src/orders/order-service.js";

function validProfile(): PublishProfileInput {
  return {
    layoutPreset: "editorial",
    sectionOrder: ["hero", "story", "menu", "gallery", "hours", "contact"],
    brandTokens: { primaryToken: "munch-green" },
    typographyPreset: "classic",
    story: "Our story",
    mediaAssets: [
      { id: "m1", kind: "gallery", sizeBytes: 1024, altText: "Front of house", rightsConfirmed: true, isAiGenerated: false },
    ],
    aiDisclosure: false,
  };
}

describe("mini-website validation", () => {
  it("accepts a valid editorial profile", () => {
    const result = validateProfile(validProfile());
    expect(result.ok).toBe(true);
    expect(result.warnings).toHaveLength(0);
  });

  it("accepts all four presets and bounded reordering", () => {
    for (const preset of ["editorial", "menu_first", "gallery", "contemporary"] as const) {
      const p = validProfile();
      p.layoutPreset = preset;
      // reverse = bounded reorder (set is preserved)
      p.sectionOrder = SECTION_ORDER(preset) as PublishProfileInput["sectionOrder"];
      expect(validateProfile(p).ok).toBe(true);
    }
  });

  it("rejects unknown sections and preset-inappropriate sections", () => {
    const p = validProfile();
    p.sectionOrder = ["hero", "story", "menu", "gallery", "hours", "contact", "pixel_canvas"] as PublishProfileInput["sectionOrder"];
    const result = validateProfile(p);
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.code === "section_not_allowed")).toBe(true);
  });

  it("rejects removing a required section (reordering only)", () => {
    const p = validProfile();
    p.sectionOrder = ["hero", "story", "menu", "gallery", "hours"] as PublishProfileInput["sectionOrder"];
    const result = validateProfile(p);
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.code === "section_missing")).toBe(true);
  });

  it("rejects unapproved colour tokens (no arbitrary CSS)", () => {
    const p = validProfile();
    p.brandTokens = { primaryToken: "#ff00ff" };
    const result = validateProfile(p);
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.code === "unapproved_token")).toBe(true);
    expect(APPROVED_BRAND_TOKENS.length).toBeGreaterThanOrEqual(5);
  });

  it("enforces gallery max 20 images and 10MB each", () => {
    const p = validProfile();
    p.mediaAssets = Array.from({ length: 21 }, (_, i) => ({
      id: `g${i}`,
      kind: "gallery" as const,
      sizeBytes: 1024,
      altText: "x",
      rightsConfirmed: true,
      isAiGenerated: false,
    }));
    expect(validateProfile(p).errors.some((e) => e.code === "gallery_limit")).toBe(true);

    const big = validProfile();
    big.mediaAssets = [
      { id: "huge", kind: "gallery", sizeBytes: 11 * 1024 * 1024, altText: "x", rightsConfirmed: true, isAiGenerated: false },
    ];
    expect(validateProfile(big).errors.some((e) => e.code === "image_too_large")).toBe(true);
  });

  it("requires rights confirmation and alt text for gallery/menu imagery", () => {
    const p = validProfile();
    p.mediaAssets = [
      { id: "m1", kind: "gallery", sizeBytes: 1024, altText: "", rightsConfirmed: false, isAiGenerated: false },
    ];
    const result = validateProfile(p);
    expect(result.errors.some((e) => e.code === "rights_not_confirmed")).toBe(true);
    expect(result.errors.some((e) => e.code === "alt_text_required")).toBe(true);
  });

  it("warns (does not block) on undisclosed AI imagery", () => {
    const p = validProfile();
    p.mediaAssets = [
      { id: "m1", kind: "gallery", sizeBytes: 1024, altText: "x", rightsConfirmed: true, isAiGenerated: true },
    ];
    const result = validateProfile(p);
    expect(result.ok).toBe(true);
    expect(result.warnings.some((w) => w.code === "ai_undisclosed")).toBe(true);
    expect(menuItemImageLimit()).toBe(4);
  });
});

function SECTION_ORDER(preset: string): string[] {
  switch (preset) {
    case "editorial":
      return ["hero", "story", "menu", "gallery", "hours", "contact"];
    case "menu_first":
      return ["menu", "hero", "gallery", "story", "hours", "contact"];
    case "gallery":
      return ["gallery", "hero", "menu", "story", "hours", "contact"];
    case "contemporary":
      return ["hero", "gallery", "story", "menu", "hours", "contact"];
    default:
      throw new Error("unknown preset");
  }
}

describe("subscription timeline", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const now = new Date("2026-12-15T09:00:00Z").getTime();

  it("trial and active allow new orders; history is always readable", () => {
    for (const state of ["trial", "active"] as const) {
      const t = evaluateSubscriptionTimeline({ state, currentPeriodEnd: new Date(now + 10 * DAY).toISOString(), graceEndsAt: null, now });
      expect(t.newOrdersAllowed).toBe(true);
      expect(t.historyReadable).toBe(true);
    }
  });

  it("past_due enters a 7-day grace with orders still allowed", () => {
    const t = evaluateSubscriptionTimeline({
      state: "past_due",
      currentPeriodEnd: new Date(now - DAY).toISOString(),
      graceEndsAt: new Date(now + 5 * DAY).toISOString(),
      now,
    });
    expect(t.effectiveState).toBe("grace");
    expect(t.newOrdersAllowed).toBe(true);
    expect(t.daysIntoGrace).toBe(5);
  });

  it("disables NEW orders after grace, history stays readable", () => {
    const t = evaluateSubscriptionTimeline({
      state: "past_due",
      currentPeriodEnd: new Date(now - 20 * DAY).toISOString(),
      graceEndsAt: new Date(now - 2 * DAY).toISOString(),
      now,
    });
    expect(t.effectiveState).toBe("expired");
    expect(t.newOrdersAllowed).toBe(false);
    expect(t.historyReadable).toBe(true);
  });

  it("plan features never gate order intake; growth/business are proposed-only", () => {
    expect(planFeatures("starter")).toContain("order intake (all channels)");
    expect(isProposedPlan("starter")).toBe(false);
    expect(isProposedPlan("growth")).toBe(true);
    expect(isProposedPlan("business")).toBe(true);
  });
});

describe("public restaurant projection (leak-fix)", () => {
  it("never includes bank/KYC/owner/paystack fields", () => {
    const record = {
      id: "r1",
      name: "Test Kitchen",
      slug: "test-kitchen",
      status: "active",
      description: "desc",
      delivery_mode: "uber_direct",
      delivery_price_cents: 1200,
      average_rating: 4.5,
      review_count: 12,
      // sensitive fields that exist on OTHER collections in the new schema:
      bankDetails: { accountNumber: "12345" },
      paystack_subaccount_code: "ACCT_123",
      verification: { isLive: true, diditDecision: { raw: "data" } },
      members: [{ role: "owner" }],
    };
    const dto = toPublicRestaurant(record, { cuisineNames: ["Wings"] });
    const json = JSON.stringify(dto);
    expect(json).not.toContain("12345");
    expect(json).not.toContain("ACCT_123");
    expect(json).not.toContain("diditDecision");
    expect(dto.cuisines).toEqual(["Wings"]);
    expect(dto.isOpen).toBe(true);
  });

  it("marks busy restaurants closed when the busy window is live", () => {
    const busyRecord = {
      id: "r2",
      name: "Busy Kitchen",
      slug: "busy-kitchen",
      status: "active",
      is_busy: true,
      busy_until: new Date(Date.now() + 3600_000).toISOString(),
    };
    expect(isRestaurantBusy(busyRecord)).toBe(true);
    expect(toPublicRestaurant(busyRecord).isOpen).toBe(false);
    const expiredRecord = { ...busyRecord, busy_until: new Date(Date.now() - 3600_000).toISOString() };
    expect(isRestaurantBusy(expiredRecord)).toBe(false);
    expect(toPublicRestaurant(expiredRecord).isOpen).toBe(true);
  });
});

describe("order references", () => {
  it("generates MM-prefixed references from an unambiguous alphabet", () => {
    for (let i = 0; i < 20; i++) {
      const ref = generateOrderReference();
      expect(ref).toMatch(/^MM-[A-HJ-NP-Z2-9]{8}$/);
    }
    const col = generateCollectionReference();
    expect(col).toMatch(/^[A-HJ-NP-Z2-9]{10}$/);
  });
});
