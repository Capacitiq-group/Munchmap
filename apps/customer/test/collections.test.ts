import { describe, expect, it } from "vitest";
import {
  collectionById,
  CURATED_COLLECTIONS,
  hasItemUnderR100,
  isHiddenGem,
  matchesLunchTags,
  UNDER_R100_CAP_CENTS,
} from "../src/lib/collections";
import { orderTimeline, ACTIVE_ORDER_STATUSES } from "../src/lib/order-timeline";
import { SA_CUISINES, saCuisineBySlug } from "../src/lib/sa-cuisines";

describe("curated collection predicates", () => {
  it("defines the five collections with ids used in URLs", () => {
    expect(CURATED_COLLECTIONS.map((c) => c.id)).toEqual([
      "local_favourites",
      "hidden_gems",
      "under_r100",
      "best_lunch",
      "newest",
    ]);
    expect(collectionById("under_r100")?.title).toBe("Under R100");
    expect(collectionById("nope")).toBeUndefined();
  });

  it("hidden gems: rating >= 4 with a low review count", () => {
    expect(isHiddenGem({ averageRating: 4.5, reviewCount: 3 })).toBe(true);
    expect(isHiddenGem({ averageRating: 4, reviewCount: 24 })).toBe(true);
    expect(isHiddenGem({ averageRating: 3.9, reviewCount: 2 })).toBe(false);
    expect(isHiddenGem({ averageRating: 4.8, reviewCount: 25 })).toBe(false);
    expect(isHiddenGem({ averageRating: 4.8, reviewCount: 0 })).toBe(false);
  });

  it("under R100: at least one item priced <= 10000 cents", () => {
    expect(UNDER_R100_CAP_CENTS).toBe(10000);
    expect(hasItemUnderR100([12000, 9900])).toBe(true);
    expect(hasItemUnderR100([10000])).toBe(true);
    expect(hasItemUnderR100([10001, 25000])).toBe(false);
    expect(hasItemUnderR100([])).toBe(false);
    expect(hasItemUnderR100([-5])).toBe(false);
  });

  it("best lunch: tag-based cuisine match (case-insensitive)", () => {
    expect(matchesLunchTags(["Burgers", "Pizza"])).toBe(true);
    expect(matchesLunchTags(["Healthy & Salads"])).toBe(true);
    expect(matchesLunchTags(["burgers"])).toBe(true);
    expect(matchesLunchTags(["Sushi", "Seafood"])).toBe(false);
  });
});

describe("order timeline", () => {
  it("active statuses include the pay-at-till state", () => {
    expect(ACTIVE_ORDER_STATUSES).toContain("awaiting_payment_at_till");
    expect(ACTIVE_ORDER_STATUSES).not.toContain("paid_at_till");
    expect(ACTIVE_ORDER_STATUSES).not.toContain("completed");
  });

  it("delivery orders walk the delivery branch", () => {
    const t = orderTimeline("out_for_delivery", "uber_direct");
    const current = t.steps.find((s) => s.current);
    expect(current?.key).toBe("out_for_delivery");
    expect(t.steps.map((s) => s.key)).toContain("ready_for_delivery");
    expect(t.steps.map((s) => s.key)).not.toContain("ready_for_collection");
  });

  it("collection orders walk the collection branch", () => {
    const t = orderTimeline("ready_for_collection", "collection");
    const current = t.steps.find((s) => s.current);
    expect(current?.key).toBe("ready_for_collection");
    expect(t.steps.map((s) => s.key)).not.toContain("out_for_delivery");
  });

  it("pay-at-till states appear in the timeline", () => {
    const awaiting = orderTimeline("awaiting_payment_at_till", "collection");
    expect(awaiting.steps.map((s) => s.key)).toContain("awaiting_payment_at_till");
    expect(awaiting.steps.find((s) => s.current)?.key).toBe("awaiting_payment_at_till");
    const paid = orderTimeline("paid_at_till", "collection");
    expect(paid.steps.find((s) => s.current)?.key).toBe("paid_at_till");
    expect(paid.steps.find((s) => s.key === "awaiting_payment_at_till")?.done).toBe(true);
  });

  it("terminal statuses render a terminal note with no current step", () => {
    const refunded = orderTimeline("refunded", "uber_direct");
    expect(refunded.terminal).toBe("Refunded");
    expect(refunded.steps.every((s) => !s.current)).toBe(true);
    expect(orderTimeline("cancelled", "collection").terminal).toBe("Cancelled");
    expect(orderTimeline("disputed", "collection").terminal).toBe("Under dispute");
  });
});

describe("SA cuisine taxonomy", () => {
  it("lists exactly the 12 taxonomy entries with slugs", () => {
    expect(SA_CUISINES).toHaveLength(12);
    expect(SA_CUISINES.map((c) => c.name)).toEqual([
      "Braai & Grills",
      "Burgers",
      "Pizza",
      "Chicken",
      "Curries & Bunny Chow",
      "Seafood",
      "Sushi",
      "Bakery & Coffee",
      "Fast Food",
      "Healthy & Salads",
      "Desserts",
      "Drinks",
    ]);
    expect(SA_CUISINES.every((c) => c.slug && c.blurb)).toBe(true);
  });

  it("resolves slugs for the discover dropdown", () => {
    expect(saCuisineBySlug("curries-bunny-chow")?.name).toBe("Curries & Bunny Chow");
    expect(saCuisineBySlug("not-a-slug")).toBeUndefined();
  });
});
