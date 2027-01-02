/**
 * Reviews (iteration-4 Gap 2). One review per completed order; the aggregate
 * rating on `restaurants` is COMPUTED FROM published reviews — the field had
 * no writer before this (pre-start #3: dead 0.00 data), so reviews are now
 * the single source and nothing else writes those columns.
 */

import { PB_COLLECTIONS } from "@numo/types";
import type PocketBase from "pocketbase";

export class ReviewError extends Error {
  constructor(
    public readonly code: "not_order_owner" | "order_not_complete" | "already_reviewed" | "invalid_rating" | "edit_window_passed",
    message?: string,
  ) {
    super(message ?? code);
  }
}

/** Orders whose status qualifies for a review (locked: completed experiences). */
export const REVIEWABLE_STATUSES = ["completed", "delivered", "collected", "served"] as const;

// Iteration-11 §4.1: edit window comes from marketConfig.review_edit_window_hours.
// The function signature accepts the window in ms — callers fetch from marketConfig.

export interface CreateReviewInput {
  orderId: string;
  rating: number;
  text?: string;
}

export async function createReview(
  pb: PocketBase,
  actorUserId: string,
  input: CreateReviewInput,
): Promise<{ reviewId: string; restaurantId: string }> {
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
    throw new ReviewError("invalid_rating");
  }
  // Iteration-7 §4: suspended users cannot review.
  if (actorUserId) {
    const actor = await pb.collection(PB_COLLECTIONS.users).getOne(actorUserId, { requestKey: null }).catch(() => null);
    if (actor?.suspended === true) throw new ReviewError("not_order_owner");
  }
  const order = await pb.collection(PB_COLLECTIONS.orders).getOne(input.orderId, { requestKey: null });
  // Ownership: the order champion (or the participant list) must be the actor.
  const isChampion = String(order.champion_user ?? "") === actorUserId;
  let isParticipant = false;
  if (!isChampion && actorUserId) {
    const rows = await pb
      .collection(PB_COLLECTIONS.orderParticipants)
      .getFullList({ filter: `order = "${input.orderId}" && user = "${actorUserId}"`, requestKey: null });
    isParticipant = rows.length > 0;
  }
  if (!isChampion && !isParticipant) throw new ReviewError("not_order_owner");
  if (!REVIEWABLE_STATUSES.includes(order.status as (typeof REVIEWABLE_STATUSES)[number])) {
    throw new ReviewError("order_not_complete");
  }
  const existing = await pb
    .collection(PB_COLLECTIONS.reviews)
    .getList(1, 1, { filter: `order = "${input.orderId}"`, requestKey: null });
  if (existing.items.length > 0) throw new ReviewError("already_reviewed");

  const review = await pb.collection(PB_COLLECTIONS.reviews).create({
    restaurant: String(order.restaurant),
    order: input.orderId,
    customer: actorUserId,
    rating: input.rating,
    text: (input.text ?? "").slice(0, 2000),
    published: true, // publish immediately (no pre-moderation)
    reported_count: 0,
  });
  await recomputeRestaurantRating(pb, String(order.restaurant));
  return { reviewId: review.id, restaurantId: String(order.restaurant) };
}

export async function editOwnReview(
  pb: PocketBase,
  actorUserId: string,
  input: { reviewId: string; rating?: number; text?: string; editWindowMs?: number },
): Promise<void> {
  const review = await pb.collection(PB_COLLECTIONS.reviews).getOne(input.reviewId, { requestKey: null });
  if (String(review.customer) !== actorUserId) throw new ReviewError("not_order_owner");
  const created = new Date(String(review.created)).getTime();
  if (Date.now() - created > (input.editWindowMs ?? 24 * 60 * 60 * 1000)) throw new ReviewError("edit_window_passed");
  const patch: Record<string, unknown> = {};
  if (input.rating !== undefined) {
    if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
      throw new ReviewError("invalid_rating");
    }
    patch.rating = input.rating;
  }
  if (input.text !== undefined) patch.text = input.text.slice(0, 2000);
  await pb.collection(PB_COLLECTIONS.reviews).update(input.reviewId, patch);
  await recomputeRestaurantRating(pb, String(review.restaurant));
}

/** Admin moderation: unpublish hides from the public list. */
export async function unpublishReview(pb: PocketBase, reviewId: string): Promise<void> {
  const review = await pb.collection(PB_COLLECTIONS.reviews).update(reviewId, { published: false });
  await recomputeRestaurantRating(pb, String(review.restaurant));
}

/**
 * Recomputes the aggregate rating from PUBLISHED reviews and writes it to the
 * restaurant. This is the ONLY writer of restaurants.average_rating /
 * review_count (pre-start #3: the columns had no source before).
 */
export async function recomputeRestaurantRating(pb: PocketBase, restaurantId: string): Promise<{ average: number; count: number }> {
  const rows = await pb
    .collection(PB_COLLECTIONS.reviews)
    .getFullList({ filter: `restaurant = "${restaurantId}" && published = true`, requestKey: null });
  const count = rows.length;
  const average = count === 0 ? 0 : rows.reduce((s, r) => s + Number(r.rating ?? 0), 0) / count;
  await pb.collection(PB_COLLECTIONS.restaurants).update(restaurantId, {
    average_rating: Math.round(average * 10) / 10,
    review_count: count,
  });
  return { average: Math.round(average * 10) / 10, count };
}

/** Public reviews list for a restaurant (published only, newest first). */
export async function publicReviews(pb: PocketBase, restaurantId: string, limit = 20) {
  const list = await pb
    .collection(PB_COLLECTIONS.reviews)
    .getList(1, limit, { filter: `restaurant = "${restaurantId}" && published = true`, sort: "-created", requestKey: null });
  return list.items.map((r) => ({
    id: r.id,
    rating: Number(r.rating),
    text: String(r.text ?? ""),
    createdAt: String(r.created),
  }));
}
