/**
 * Read-only reviews list for the portal (iteration-4 Gap 2): published
 * reviews for the signed-in owner's restaurant via services/api
 * publicReviews — the portal never writes reviews and never unpublishes
 * them (that is admin moderation).
 *
 * reviews.list rule is `published = true` anyway, but the membership-scoped
 * superuser read + projection keeps the raw records (customer relation ids,
 * order ids, reported counters) inside the server. The aggregate comes from
 * restaurants.average_rating / review_count — written by the review service
 * on every create/edit/unpublish.
 */
import { createServerFn } from "@tanstack/react-start";
import { publicReviews } from "@munchmap/api";
import { PB_COLLECTIONS } from "@munchmap/types";
import { GuardError, fnError, fnOk, num, requireMembership, str, toFnError } from "./fn-kit.js";
import type { FnResult, ReviewsListDto } from "../lib/api-types.js";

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
