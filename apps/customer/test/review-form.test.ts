import { describe, expect, it } from "vitest";
import {
  buildReportRequest,
  buildReviewSubmission,
  isReportTargetType,
  isReviewableStatus,
  REVIEWABLE_ORDER_STATUSES,
} from "../src/lib/review-form";

describe("review submission payload builder", () => {
  it("accepts an in-range integer rating with optional trimmed text", () => {
    const result = buildReviewSubmission("order123", 4, "  Great bunny chow  ");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.payload).toEqual({ orderId: "order123", rating: 4, text: "Great bunny chow" });
    }
  });

  it("omits text entirely when empty", () => {
    const result = buildReviewSubmission("order123", 5, "   ");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.payload.text).toBeUndefined();
  });

  it("rejects ratings outside 1-5 and non-integers", () => {
    for (const rating of [0, -1, 6, 3.5, Number.NaN]) {
      const result = buildReviewSubmission("order123", rating);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(/between 1 and 5/);
    }
  });

  it("rejects an empty order id", () => {
    const result = buildReviewSubmission("  ", 3);
    expect(result.ok).toBe(false);
  });

  it("truncates text to the 2000-char review limit", () => {
    const result = buildReviewSubmission("order123", 2, "x".repeat(2500));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.payload.text?.length).toBe(2000);
  });

  it("treats exactly the services/api REVIEWABLE_STATUSES as reviewable", () => {
    expect(REVIEWABLE_ORDER_STATUSES).toEqual(["completed", "delivered", "collected"]);
    expect(isReviewableStatus("completed")).toBe(true);
    expect(isReviewableStatus("delivered")).toBe(true);
    expect(isReviewableStatus("collected")).toBe(true);
    expect(isReviewableStatus("ready")).toBe(false);
    expect(isReviewableStatus("draft")).toBe(false);
  });
});

describe("report target_type builder (review reports)", () => {
  it("maps a review report to target_type review with the relation id", () => {
    const result = buildReportRequest({ restaurantId: "rest1", targetType: "review", reviewId: "rev9" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.payload.targetType).toBe("review");
      expect(result.payload.reviewId).toBe("rev9");
    }
  });

  it("requires a review id for review reports", () => {
    const result = buildReportRequest({ restaurantId: "rest1", targetType: "review" });
    expect(result.ok).toBe(false);
  });

  it("requires a media id for image_lightbox reports", () => {
    expect(buildReportRequest({ restaurantId: "r", targetType: "image_lightbox" }).ok).toBe(false);
    const ok = buildReportRequest({ restaurantId: "r", targetType: "image_lightbox", mediaAssetId: "m1" });
    expect(ok.ok).toBe(true);
  });

  it("keeps the locked schema values and falls back to other", () => {
    expect(isReportTargetType("profile_header")).toBe(true);
    expect(isReportTargetType("menu_item")).toBe(true);
    expect(isReportTargetType("banana")).toBe(false);
    const result = buildReportRequest({ restaurantId: "r" });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.payload.targetType).toBe("other");
  });

  it("carries the menu item relation for menu_item reports", () => {
    const result = buildReportRequest({ restaurantId: "r", targetType: "menu_item", menuItemId: "mi7" });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.payload.menuItemId).toBe("mi7");
  });
});
