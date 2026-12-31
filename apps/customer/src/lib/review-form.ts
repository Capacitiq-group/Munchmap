/**
 * Review submission + report-target helpers (iteration-4 Gap 2) — pure and
 * client-safe. The server function re-validates with services/api
 * createReview (authoritative); this builder keeps invalid payloads out of
 * the request and gives the UI its friendly error strings.
 */

/**
 * Order statuses that qualify for a review — mirrors services/api
 * REVIEWABLE_STATUSES (kept in sync; the server is authoritative).
 */
export const REVIEWABLE_ORDER_STATUSES = ["completed", "delivered", "collected"] as const;

export function isReviewableStatus(status: string): boolean {
  return (REVIEWABLE_ORDER_STATUSES as readonly string[]).includes(status);
}

export interface ReviewSubmission {
  orderId: string;
  rating: number;
  text?: string;
}

export type ReviewBuildResult =
  | { ok: true; payload: ReviewSubmission }
  | { ok: false; error: string };

/**
 * Builds the review submission payload: integer rating clamped to 1-5 is a
 * hard error (never silently corrected), optional text trimmed to 2000.
 */
export function buildReviewSubmission(orderId: string, rating: number, text?: string): ReviewBuildResult {
  if (!orderId.trim()) return { ok: false, error: "No order to review." };
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return { ok: false, error: "Pick a star rating between 1 and 5." };
  }
  const trimmed = (text ?? "").trim().slice(0, 2000);
  return {
    ok: true,
    payload: {
      orderId,
      rating,
      ...(trimmed ? { text: trimmed } : {}),
    },
  };
}

// ------------------------------------------------------------- report targets

/**
 * content_reports.target_type — the five locked schema values. Each customer
 * surface maps to exactly one so moderation knows what was flagged.
 */
export const REPORT_TARGET_TYPES = [
  "profile_header",
  "image_lightbox",
  "menu_item",
  "review",
  "other",
] as const;

export type ReportTargetType = (typeof REPORT_TARGET_TYPES)[number];

export function isReportTargetType(value: unknown): value is ReportTargetType {
  return typeof value === "string" && (REPORT_TARGET_TYPES as readonly string[]).includes(value);
}

export interface ReportRequestInput {
  restaurantId: string;
  targetType?: string;
  menuItemId?: string;
  mediaAssetId?: string;
  reviewId?: string;
}

export type ReportBuildResult =
  | {
      ok: true;
      payload: {
        restaurantId: string;
        targetType: ReportTargetType;
        menuItemId?: string;
        mediaAssetId?: string;
        reviewId?: string;
      };
    }
  | { ok: false; error: string };

/**
 * Builds the content-report request: target_type MUST be one of the five
 * schema values, and review/menu/media targets carry their relation id.
 */
export function buildReportRequest(input: ReportRequestInput): ReportBuildResult {
  if (!input.restaurantId.trim()) return { ok: false, error: "Missing restaurant for the report." };
  const targetType: ReportTargetType = isReportTargetType(input.targetType)
    ? input.targetType
    : "other";
  if (input.targetType !== undefined && !isReportTargetType(input.targetType)) {
    return { ok: false, error: "Unknown report target." };
  }
  if (targetType === "review" && !input.reviewId?.trim()) {
    return { ok: false, error: "A review report needs the review id." };
  }
  if (targetType === "image_lightbox" && !input.mediaAssetId?.trim()) {
    return { ok: false, error: "An image report needs the media id." };
  }
  return {
    ok: true,
    payload: {
      restaurantId: input.restaurantId,
      targetType,
      ...(input.menuItemId?.trim() ? { menuItemId: input.menuItemId.trim() } : {}),
      ...(input.mediaAssetId?.trim() ? { mediaAssetId: input.mediaAssetId.trim() } : {}),
      ...(input.reviewId?.trim() ? { reviewId: input.reviewId.trim() } : {}),
    },
  };
}
