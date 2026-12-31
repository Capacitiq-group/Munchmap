/**
 * Content reports (iteration 3 §4 + iteration-4 Gap 2/5): any AUTHENTICATED
 * customer can report misleading content from the profile header, the image
 * lightbox, a menu item, a review or an order (other). The reasons mirror
 * the content_reports schema select exactly, and target_type now matches the
 * surface the report button lives on — review reports carry the review
 * relation id, image reports the media_asset id, menu-item reports the
 * menu_item id.
 *
 * Reporting also flips the moderation counters server-side
 * (admin-service flagReviewReported / flagMediaReported) so reported reviews
 * and media enter the queue state without any client-side writes.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { flagMediaReported, flagReviewReported, getPocketbaseEnv } from "@munchmap/api";
import { PB_COLLECTIONS, createUserClient, getSuperuserClient } from "@munchmap/types";
import { CONTENT_REPORT_REASONS } from "../lib/report-reasons";
import { REPORT_TARGET_TYPES } from "../lib/review-form";

const inputSchema = z.object({
  token: z.string().min(1),
  restaurantId: z.string().min(1).max(30),
  reason: z.enum(CONTENT_REPORT_REASONS),
  /** Which surface the report was raised from (locked schema select). */
  targetType: z.enum(REPORT_TARGET_TYPES),
  menuItemId: z.string().max(30).optional(),
  mediaAssetId: z.string().max(30).optional(),
  reviewId: z.string().max(30).optional(),
  note: z.string().max(1000).optional(),
});

export type SubmitReportRequest = z.infer<typeof inputSchema>;

export interface SubmitReportOutcome {
  ok: boolean;
  code?: string;
  message?: string;
}

export const submitContentReportFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => inputSchema.parse(input))
  .handler(async ({ data }): Promise<SubmitReportOutcome> => {
    const env = getPocketbaseEnv();
    const userPb = createUserClient(env, data.token);
    const auth = await userPb.collection(PB_COLLECTIONS.users).authRefresh().catch(() => null);
    if (!auth) {
      return { ok: false, code: "not_authenticated", message: "Sign in to report content." };
    }
    const pb = await getSuperuserClient(env);

    // The restaurant must exist; the report is otherwise accepted as-is
    // (moderation triages reasons in the admin app).
    const restaurant = await pb
      .collection(PB_COLLECTIONS.restaurants)
      .getOne(data.restaurantId, { requestKey: null })
      .catch(() => null);
    if (!restaurant) {
      return { ok: false, code: "restaurant_not_found", message: "Restaurant not found." };
    }

    // Relation ids must resolve — a dangling review/media id would break
    // moderation actions later.
    if (data.reviewId) {
      const review = await pb
        .collection(PB_COLLECTIONS.reviews)
        .getOne(data.reviewId, { requestKey: null })
        .catch(() => null);
      if (!review) return { ok: false, code: "review_not_found", message: "That review no longer exists." };
    }
    if (data.mediaAssetId) {
      const asset = await pb
        .collection(PB_COLLECTIONS.mediaAssets)
        .getOne(data.mediaAssetId, { requestKey: null })
        .catch(() => null);
      if (!asset) return { ok: false, code: "media_not_found", message: "That image no longer exists." };
    }

    try {
      await pb.collection(PB_COLLECTIONS.contentReports).create({
        restaurant: data.restaurantId,
        reason: data.reason,
        status: "open",
        target_type: data.targetType,
        ...(data.menuItemId ? { menu_item: data.menuItemId } : {}),
        ...(data.mediaAssetId ? { media_asset: data.mediaAssetId } : {}),
        ...(data.reviewId ? { review: data.reviewId } : {}),
        ...(data.note ? { note: data.note.slice(0, 1000) } : {}),
      });
      // Moderation counters (reported_count + 'reported' status) move here,
      // server-side — the public surfaces keep showing reported media/reviews.
      if (data.reviewId) await flagReviewReported(pb, data.reviewId).catch(() => undefined);
      if (data.mediaAssetId) await flagMediaReported(pb, data.mediaAssetId).catch(() => undefined);
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        code: "report_failed",
        message: err instanceof Error ? err.message : "Could not submit the report.",
      };
    }
  });
