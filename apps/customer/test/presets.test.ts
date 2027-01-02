/**
 * DOM-structure checks for the four layout presets (iteration 6 §A).
 * Rendered server-side (react-dom/server renderToStaticMarkup) with the
 * router Link + report server fn mocked so the pure render runs in node.
 */
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@tanstack/react-router", async () => {
  const { createElement: h } = await import("react");
  return {
    Link: (props: { to?: string; children?: unknown; className?: string }) =>
      h("a", { href: typeof props.to === "string" ? props.to : "#", className: props.className }, props.children as never),
    useNavigate: () => async () => undefined,
    useSearch: () => ({}),
  };
});
vi.mock("../src/server/reports", () => ({ submitContentReportFn: async () => ({ ok: true }) }));

import {
  EditorialPreset,
  MenuFirstPreset,
  GalleryPreset,
  ContemporaryPreset,
  PresetRestaurantRenderer,
  ItemDetailLightbox,
  menuFirstQuote,
  type PresetContext,
} from "../src/components/presets";
import type { PublicMenuItemWithAllergens, PublicRestaurantPageData } from "../src/server/public-restaurant";
import { resolveProfileDesign, type LayoutPreset } from "../src/lib/preset-contract";

const SECTION_IDS = [
  "hero",
  "story",
  "featured_dishes",
  "menu_categories",
  "gallery",
  "promotions",
  "reviews",
  "hours_location",
  "contact_socials",
  "delivery_cta",
  "collection_cta",
  "dine_in_cta",
  "group_order_cta",
] as const;

const items: PublicMenuItemWithAllergens[] = [
  {
    id: "m1", name: "Braai Platter", description: "Slow-grilled meats", priceCents: 12500,
    isAvailable: true, isFeatured: true, dietaryTags: [], allergens: ["gluten"],
    allergenConfirmedNone: false, imageUrls: [], categoryId: "c1", categoryName: "",
  },
  {
    id: "m2", name: "Green Bowl", description: "Garden salad", priceCents: 6500,
    isAvailable: true, isFeatured: false, dietaryTags: ["vegan"], allergens: [],
    allergenConfirmedNone: true, imageUrls: [], categoryId: "c1", categoryName: "",
  },
];

function makeData(preset: LayoutPreset, overrides: Partial<PublicRestaurantPageData> = {}): PublicRestaurantPageData {
  return {
    found: true,
    canonicalSlug: "the-kitchen",
    slugIsStale: false,
    restaurant: {
      id: "r1", name: "The Kitchen", slug: "the-kitchen", description: "A destination kitchen.",
      city: "Cape Town", cuisines: ["Braai & Grills"], averageRating: 4.5, reviewCount: 12,
      isOpen: true,
    busyMode: false, deliveryEnabled: true, collectionEnabled: true, deliveryMode: "restaurant_courier",
      deliveryPriceCents: 2500, estimatedPreparationMinutes: 25, dineInEnabled: true,
      payAtTillEnabled: false, cashAtTillEnabled: false,
      logoUrl: undefined, coverImageUrl: "https://img.example/cover.jpg",
    },
    categories: [{ id: "c1", name: "Mains" }],
    items,
    aiDisclosure: true,
    groupOrderEnabled: true,
    indexation: { indexable: true, score: 1, missing: [] },
    promotions: [{ code: "SAVE10", label: "10% off food", minFoodSubtotalCents: 5000 }],
    reviews: [{ id: "rev1", rating: 5, text: "Best braai in town.", createdAt: "2026-01-01T10:00:00.000Z" }],
    gallery: [
      { id: "g1", url: "https://img.example/g1.jpg", altText: "Plating", isAiGenerated: false },
      { id: "g2", url: "https://img.example/g2.jpg", altText: "Interior", isAiGenerated: false },
      { id: "g3", url: "https://img.example/g3.jpg", altText: "Pass", isAiGenerated: false },
    ],
    hours: {
      openNow: false, openSource: "special_closed", openReason: "public holiday",
      days: [{ dayOfWeek: 1, openTime: "09:00", closeTime: "17:00", isClosed: false }],
      specialDays: [{ date: "2026-12-31", status: "closed", note: "public holiday" }],
      specialToday: { date: "2026-12-31", status: "closed", note: "public holiday" },
    },
    profile: resolveProfileDesign({ layout_preset: preset }),
    ...overrides,
  };
}

function makeCtx(data: PublicRestaurantPageData, over: Partial<PresetContext> = {}): PresetContext {
  const groups = data.categories
    .map((c) => ({ id: c.id, name: c.name, items: data.items.filter((i) => i.categoryId === c.id) }))
    .filter((g) => g.items.length > 0);
  return {
    data,
    restaurant: data.restaurant!,
    groups,
    closed: false,
    hoursStatus: { open: false, source: "special_closed", reason: "public holiday" },
    aiBadge: true,
    favouritedItemIds: new Set(),
    addItem: () => undefined,
    openItem: () => undefined,
    openGalleryImage: () => undefined,
    toggleItemFavourite: () => undefined,
    reportProfile: () => undefined,
    reportMenuItem: () => undefined,
    reportReview: () => undefined,
    reportMedia: () => undefined,
    startGroupOrder: () => undefined,
    chooseFulfillment: () => undefined,
    activeFulfillment: "collection",
    cartCount: 0,
    openCart: () => undefined,
    quantityFor: () => 0,
    reviewGate: null,
    ...over,
  };
}

function render(node: React.ReactElement): string {
  return renderToStaticMarkup(node);
}

describe("editorial preset", () => {
  const html = render(createElement(EditorialPreset, { ctx: makeCtx(makeData("editorial")), orderPanel: null }));

  it("renders the collage hero grid + preset root", () => {
    expect(html).toContain('data-preset="editorial"');
    expect(html).toContain("preset-editorial-collage");
  });

  it("renders every semantic section for SEO", () => {
    for (const id of SECTION_IDS) {
      expect(html).toContain(`data-section="${id}"`);
    }
  });

  it("carries the shared behaviours", () => {
    expect(html).toContain("Report profile"); // profile-header report button
    expect(html).toContain("Local Favourites"); // collection label strip
    expect(html).toContain('aria-label="Save Braai Platter to favourites"'); // hearts on menu items
    expect(html).toContain(">AI<"); // ai_disclosure badge
    expect(html).toContain("Gluten"); // allergen chips
    expect(html).toContain("SAVE10"); // promotions strip
    expect(html).toContain("Best braai in town."); // reviews with per-review report
    expect(html).toContain("Closed"); // distinct closed badge
    expect(html).toContain("public holiday"); // special-hours message
  });
});

describe("menu_first preset", () => {
  const html = render(createElement(MenuFirstPreset, { ctx: makeCtx(makeData("menu_first")), orderPanel: null }));

  it("renders the cream takeaway layout with the overlapping quote card", () => {
    expect(html).toContain('data-preset="menu_first"');
    expect(html).toContain("preset-menufirst-quote");
    expect(html).toContain("bg-cream");
  });

  it("leads with the menu (collapsible categories + dish rows) and no reservation CTA", () => {
    expect(html).toContain("<details");
    expect(html).toContain("Best braai in town."); // quote card uses the top review
    expect(html.toLowerCase()).not.toContain("reserv");
    for (const id of ["hero", "featured_dishes", "menu_categories", "promotions", "reviews", "hours_location", "contact_socials"] as const) {
      expect(html).toContain(`data-section="${id}"`);
    }
  });
});

describe("gallery preset", () => {
  const html = render(createElement(GalleryPreset, { ctx: makeCtx(makeData("gallery")), orderPanel: null }));
  it("renders the dense photo grid filling the top, actions below", () => {
    expect(html).toContain('data-preset="gallery"');
    expect(html).toContain("preset-gallery-grid");
    // up to 10 photos (cover + 3 gallery = 4 tiles here)
    expect((html.match(/Open image:/g) ?? []).length).toBe(4);
    // The photo grid fills the top — it precedes the name/hero section.
    expect(html.indexOf("preset-gallery-grid")).toBeLessThan(html.indexOf('data-section="hero"'));
  });
});

describe("contemporary preset", () => {
  const html = render(createElement(ContemporaryPreset, { ctx: makeCtx(makeData("contemporary")), orderPanel: null }));
  it("renders the full-bleed dark hero with the brand statement", () => {
    expect(html).toContain('data-preset="contemporary"');
    expect(html).toContain("preset-contemporary-hero");
    expect(html).toContain("bg-brand-dark");
    expect(html).toContain("Done properly."); // serif brand statement overlay
  });
});

describe("preset renderer + closed state", () => {
  it("switches on the selected preset id", () => {
    for (const preset of ["editorial", "menu_first", "gallery", "contemporary"] as const) {
      const html = render(
        createElement(PresetRestaurantRenderer, { preset, ctx: makeCtx(makeData(preset)), orderPanel: null }),
      );
      expect(html).toContain(`data-preset="${preset}"`);
    }
  });

  it("disables ordering CTAs and marks the closed state when the kitchen is closed", () => {
    const ctx = makeCtx(makeData("editorial"), { closed: true });
    const html = render(createElement(EditorialPreset, { ctx, orderPanel: null }));
    expect(html).toContain("disabled");
    expect(html).toContain("data-closed-note");
    expect(html).toContain("Closed right now — ordering opens during trading hours.");
  });

  it("drops the add buttons on the lightbox when closed", () => {
    const html = render(
      createElement(ItemDetailLightbox, {
        item: items[0]!,
        restaurant: makeData("editorial").restaurant!,
        closed: true,
        aiBadge: true,
        favourited: false,
        onToggleFavourite: () => undefined,
        onReport: () => undefined,
        onClose: () => undefined,
        onAdd: () => undefined,
      }),
    );
    expect(html).toContain("disabled");
    expect(html).toContain("Contains gluten");
  });
});

describe("menu-first quote selection", () => {
  it("uses the top review text when one exists", () => {
    const q = menuFirstQuote(makeData("menu_first"));
    expect(q.text).toBe("Best braai in town.");
    expect(q.attribution).toBe("Diner review");
  });
  it("falls back to the aggregate rating summary", () => {
    const data = makeData("menu_first", { reviews: [] });
    const q = menuFirstQuote(data);
    expect(q.text).toContain("12 diners rate this kitchen 4.5 out of 5");
    expect(q.attribution).toBe("Rating summary");
  });
});
