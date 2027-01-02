/**
 * Reviews server functions (iteration-4 Gap 2 + iteration 6): the published
 * reviews list for the signed-in member's restaurant via services/api
 * publicReviews — the portal never writes reviews and never unpublishes
 * them (that is admin moderation). Iteration 6 adds the per-review REPORT
 * action: a content_reports row with target_type="review" for admin
 * moderation triage.
 *
 * reviews.list rule is `published = true` anyway, but the membership-scoped
 * superuser read + projection keeps the raw records (customer relation ids,
 * order ids, reported counters) inside the server. The aggregate comes from
 * restaurants.average_rating / review_count — written by the review service
 * on every create/edit/unpublish.
 */
import { createServerFn } from "@tanstack/react-start";
import { publicReviews } from "@numo/api";
import { PB_COLLECTIONS } from "@numo/types";
import { requireCapability, GuardError, fnError, fnOk, num, requireMembership, str, toFnError } from "./fn-kit.js";
import type { FnResult, ReportReviewDto, ReviewsListDto } from "../lib/api-types.js";

export const reviewsListFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<FnResult<ReviewsListDto>> => {
    try {
      const guard = await requireMembership();
      const rows = await publicReviews(guard.suPb, guard.restaurantId, 50);
      const restaurant = await guard.suPb
        .collection(PB_COLLECTIONS.restaurants)
        .getOne(guard.restaurantId, { requestKey: null });
      const r = restaurant as unknown as Record<string, unknown>;
      return fnOk({
        reviews: rows,
        averageRating: num(r, "average_rating"),
        reviewCount: num(r, "review_count"),
        restaurantName: str(r, "name"),
      });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  },
);

/**
 * Reports a published review for admin moderation (iteration 6). Membership-
 * guarded: the review must belong to the signed-in member's restaurant.
 * Creates a content_reports row with target_type="review" — moderation
 * itself (hiding the review) stays an admin-app action; the portal only
 * files the report.
 */
export const reportReviewFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { reviewId: string; reason: string; note?: string })
  .handler(async ({ data }): Promise<FnResult<ReportReviewDto>> => {
    try {
      const guard = await requireCapability("reviews_report");
      const REVIEW_REASONS = new Set([
        "misleading_image",
        "ai_misrepresentation",
        "inappropriate_content",
        "copyright",
        "wrong_info",
        "other",
      ]);
      const reason = str(data as unknown as Record<string, unknown>, "reason");
      if (!REVIEW_REASONS.has(reason)) {
        return fnError("invalid_input", { reason: "Pick a reason for the report." });
      }
      const note = str(data as unknown as Record<string, unknown>, "note").slice(0, 500);

      // The review must exist AND belong to this restaurant (superuser read
      // strictly after the membership guard; reviews list rules would leak
      // nothing anyway, but this keeps the scoping explicit).
      const review = await guard.suPb
        .collection(PB_COLLECTIONS.reviews)
        .getOne(data.reviewId, { requestKey: null })
        .catch(() => null);
      if (!review) {
        return fnError("not_found", { review: "That review no longer exists." });
      }
      if (str(review as unknown as Record<string, unknown>, "restaurant") !== guard.restaurantId) {
        return fnError("not_found", { review: "That review is not on your listing." });
      }

      // content_reports.createRule is AUTHED — create with the user's own
      // token so the write happens under the caller's identity.
      const created = await guard.userPb.collection(PB_COLLECTIONS.contentReports).create({
        restaurant: guard.restaurantId,
        review: data.reviewId,
        target_type: "review",
        reason,
        status: "open",
        reported_by_user: guard.userId,
        ...(note ? { note } : {}),
      });
      return fnOk({ reported: true, reportId: created.id });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  });
