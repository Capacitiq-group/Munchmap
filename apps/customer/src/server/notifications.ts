/**
 * Notification preferences (iteration 6 §B5).
 *
 * users.email_order_updates (default ON) + users.email_promotions (default
 * OFF) — persisted through the USER-TOKEN client: the users update rule
 * allows self-updates and blocks only the protected columns (verified /
 * account_type / referral_code / referred_by), so the browser client can
 * write its own two bools directly. The server function exists so the
 * defaults are also applied at registration (see server/register.ts) and
 * the payload stays explicit rather than an ad-hoc patch object.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { PB_COLLECTIONS, createUserClient, getSuperuserClient } from "@numo/types";
import { getPocketbaseEnv } from "@numo/api";

const schema = z.object({
  token: z.string().min(1),
  emailOrderUpdates: z.boolean(),
  emailPromotions: z.boolean(),
});

export interface NotificationPrefsOutcome {
  ok: boolean;
  code?: string;
  message?: string;
  emailOrderUpdates?: boolean;
  emailPromotions?: boolean;
}

export const updateNotificationPrefsFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => schema.parse(input))
  .handler(async ({ data }): Promise<NotificationPrefsOutcome> => {
    const env = getPocketbaseEnv();
    const userPb = createUserClient(env, data.token);
    const auth = await userPb.collection(PB_COLLECTIONS.users).authRefresh().catch(() => null);
    if (!auth) {
      return { ok: false, code: "not_authenticated", message: "Session expired — sign in again." };
    }
    try {
      await userPb.collection(PB_COLLECTIONS.users).update(auth.record.id, {
        email_order_updates: data.emailOrderUpdates,
        email_promotions: data.emailPromotions,
      });
      return { ok: true, emailOrderUpdates: data.emailOrderUpdates, emailPromotions: data.emailPromotions };
    } catch (err) {
      return {
        ok: false,
        code: "prefs_failed",
        message: err instanceof Error ? err.message : "Could not save the preferences.",
      };
    }
  });

export interface NotificationPrefs {
  emailOrderUpdates: boolean;
  emailPromotions: boolean;
}

/** Launch defaults (registration writes them onto the new user row). */
export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  emailOrderUpdates: true,
  emailPromotions: false,
};

// ---------------------------------------------------------------------------
// Notifications centre (iteration-13 §33/§D34): the user's push history,
// read server-side through the superuser client (notification_log has no
// client rules — the caller's token is verified first, exactly like
// myReviewsFn).
// ---------------------------------------------------------------------------

const listSchema = z.object({ token: z.string().min(1) });

export interface NotificationRow {
  id: string;
  type: string;
  summary: string;
  sentAt: string;
  deliveryStatus: string;
}

export interface NotificationListOutcome {
  ok: boolean;
  code?: string;
  message?: string;
  notifications: NotificationRow[];
}

export const listNotificationsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => listSchema.parse(input))
  .handler(async ({ data }): Promise<NotificationListOutcome> => {
    const env = getPocketbaseEnv();
    const userPb = createUserClient(env, data.token);
    const auth = await userPb.collection(PB_COLLECTIONS.users).authRefresh().catch(() => null);
    if (!auth) {
      return { ok: false, code: "not_authenticated", message: "Sign in to see your notifications.", notifications: [] };
    }
    const pb = await getSuperuserClient(env);
    const rows = await pb
      .collection(PB_COLLECTIONS.notificationLog)
      .getFullList({
        filter: `user = "${auth.record.id.replace(/"/g, "")}"`,
        sort: "-sent_at",
        requestKey: null,
      })
      .catch(() => []);
    return {
      ok: true,
      notifications: rows.map((r) => ({
        id: String(r.id),
        type: String(r.type ?? ""),
        summary: String(r.payload_summary ?? ""),
        sentAt: String(r.sent_at ?? ""),
        deliveryStatus: String(r.delivery_status ?? ""),
      })),
    };
  });
