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
import { createReview, editOwnReview, getPocketbaseEnv, ReviewError } from "@munchmap/api";
import { PB_COLLECTIONS, createUserClient, getSuperuserClient } from "@munchmap/types";
import type { OwnReviewRow } from "../lib/review-edit";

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

// ------------------------------------------------- edit + fetch own reviews

const editSchema = z.object({
  token: z.string().min(1),
  reviewId: z.string().min(1).max(30),
  rating: z.number().int().min(1).max(5),
  text: z.string().max(2000).optional(),
});

export interface EditReviewOutcome {
  ok: boolean;
  code?: string;
  message?: string;
}

/**
 * Edits the caller's OWN review through services/api editOwnReview — the
 * 24h window, ownership and rating bounds are enforced there
 * (edit_window_passed / not_order_owner / invalid_rating).
 */
export const editReviewFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => editSchema.parse(input))
  .handler(async ({ data }): Promise<EditReviewOutcome> => {
    const env = getPocketbaseEnv();
    const userPb = createUserClient(env, data.token);
    const auth = await userPb.collection(PB_COLLECTIONS.users).authRefresh().catch(() => null);
    if (!auth) {
      return { ok: false, code: "not_authenticated", message: "Session expired — sign in again." };
    }
    const pb = await getSuperuserClient(env);
    try {
      await editOwnReview(pb, auth.record.id, {
        reviewId: data.reviewId,
        rating: data.rating,
        ...(data.text !== undefined ? { text: data.text } : {}),
      });
      return { ok: true };
    } catch (err) {
      if (err instanceof ReviewError) {
        return { ok: false, code: err.code, message: FRIENDLY_REVIEW_ERRORS[err.code] ?? err.code };
      }
      return {
        ok: false,
        code: "review_failed",
        message: err instanceof Error ? err.message : "Could not update the review.",
      };
    }
  });

const ownSchema = z.object({
  token: z.string().min(1),
  /** Optionally scope to specific order ids (the /order-status page does). */
  orderIds: z.array(z.string().min(1).max(30)).max(50).optional(),
});

export interface MyReviewsOutcome {
  ok: boolean;
  code?: string;
  message?: string;
  reviews: OwnReviewRow[];
}

/**
 * The caller's own reviews (with the order relation) so the order-status
 * page can flip completed orders into "Edit review" mode with prefilled
 * rating/text and the 24h window from createdAt.
 */
export const myReviewsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => ownSchema.parse(input))
  .handler(async ({ data }): Promise<MyReviewsOutcome> => {
    const env = getPocketbaseEnv();
    const userPb = createUserClient(env, data.token);
    const auth = await userPb.collection(PB_COLLECTIONS.users).authRefresh().catch(() => null);
    if (!auth) {
      return { ok: false, code: "not_authenticated", message: "Session expired — sign in again.", reviews: [] };
    }
    const pb = await getSuperuserClient(env);
    const filter = [`customer = "${auth.record.id}"`, ...(data.orderIds?.length ? [data.orderIds.map((id) => `order = "${id.replace(/"/g, "")}"`).join(" || ")] : [])].join(" && ");
    const rows = await pb
      .collection(PB_COLLECTIONS.reviews)
      .getFullList({ filter, requestKey: null })
      .catch(() => []);
    return {
      ok: true,
      reviews: rows.map((r) => ({
        id: String(r.id),
        orderId: String(r.order ?? ""),
        restaurantId: String(r.restaurant ?? ""),
        rating: Number(r.rating ?? 0),
        text: String(r.text ?? ""),
        createdAt: String(r.created ?? ""),
      })),
    };
  });
