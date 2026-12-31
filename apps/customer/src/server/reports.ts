/**
 * Content reports (iteration 3 §4): any AUTHENTICATED customer can report
 * misleading content from the profile header, the image lightbox or a menu
 * item. The reasons mirror the content_reports schema select exactly.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getPocketbaseEnv } from "@munchmap/api";
import { PB_COLLECTIONS, createUserClient, getSuperuserClient } from "@munchmap/types";
import { CONTENT_REPORT_REASONS } from "../lib/report-reasons";

const inputSchema = z.object({
  token: z.string().min(1),
  restaurantId: z.string().min(1).max(30),
  reason: z.enum(CONTENT_REPORT_REASONS),
  menuItemId: z.string().max(30).optional(),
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

    try {
      await pb.collection(PB_COLLECTIONS.contentReports).create({
        restaurant: data.restaurantId,
        reason: data.reason,
        status: "open",
        reported_by_user: auth.record.id,
        ...(data.menuItemId ? { menu_item: data.menuItemId } : {}),
        ...(data.note ? { note: data.note.slice(0, 1000) } : {}),
      });
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        code: "report_failed",
        message: err instanceof Error ? err.message : "Could not submit the report.",
      };
    }
  });
