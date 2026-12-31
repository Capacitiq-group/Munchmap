/**
 * Review submission (iteration-4 Gap 2): one review per completed order,
 * written through services/api createReview with the SIGNED-IN user's id.
 *
 * The reviews collection has no client create rule, so after the token is
 * verified server-side the write runs on the superuser client — ownership,
 * completion and the one-review-per-order rule are enforced by createReview
 * (never by this thin wrapper). Server verdicts surface as friendly copy.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createReview, getPocketbaseEnv, ReviewError } from "@munchmap/api";
import { PB_COLLECTIONS, createUserClient, getSuperuserClient } from "@munchmap/types";

const inputSchema = z.object({
  token: z.string().min(1),
  orderId: z.string().min(1).max(30),
  rating: z.number().int().min(1).max(5),
  text: z.string().max(2000).optional(),
});

export interface SubmitReviewOutcome {
  ok: boolean;
  code?: string;
  message?: string;
  reviewId?: string;
}

const FRIENDLY_REVIEW_ERRORS: Record<string, string> = {
  already_reviewed: "You've already reviewed this order.",
  not_order_owner: "Only diners on this order can review it.",
  order_not_complete: "You can review this order once it's completed.",
  invalid_rating: "Pick a star rating between 1 and 5.",
  edit_window_passed: "The edit window for this review has passed.",
};

export const submitReviewFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => inputSchema.parse(input))
  .handler(async ({ data }): Promise<SubmitReviewOutcome> => {
    const env = getPocketbaseEnv();
    const userPb = createUserClient(env, data.token);
    const auth = await userPb.collection(PB_COLLECTIONS.users).authRefresh().catch(() => null);
    if (!auth) {
      return { ok: false, code: "not_authenticated", message: "Session expired — sign in again." };
    }
    const pb = await getSuperuserClient(env);
    try {
      const result = await createReview(pb, auth.record.id, {
        orderId: data.orderId,
        rating: data.rating,
        ...(data.text !== undefined ? { text: data.text } : {}),
      });
      return { ok: true, reviewId: result.reviewId };
    } catch (err) {
      if (err instanceof ReviewError) {
        return { ok: false, code: err.code, message: FRIENDLY_REVIEW_ERRORS[err.code] ?? err.code };
      }
      return {
        ok: false,
        code: "review_failed",
        message: err instanceof Error ? err.message : "Could not submit the review.",
      };
    }
  });
