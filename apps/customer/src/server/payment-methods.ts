/**
 * Saved-card management (iteration-8 §2): list/remove/set-default via the
 * user's own token (rules are customer-scoped). Charging happens through
 * chargeWithSavedCard in the checkout flow; card DATA is captured by
 * services/api from Paystack webhook/verify payloads — the client never
 * touches authorization codes.
 */

import { createServerFn } from "@tanstack/react-start";
import PocketBase from "pocketbase";
import { PB_COLLECTIONS } from "@munchmap/types";
import { getPocketbaseEnv } from "@munchmap/api";

async function userPbFromToken(token: string): Promise<PocketBase> {
  const pb = new PocketBase(getPocketbaseEnv().serverUrl);
  pb.autoCancellation(false);
  pb.authStore.save(token, null);
  await pb.collection(PB_COLLECTIONS.users).authRefresh();
  return pb;
}

export const savedCardsFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { token: string })
  .handler(async ({ data }) => {
    const pb = await userPbFromToken(data.token);
    const rows = await pb.collection(PB_COLLECTIONS.customerPaymentMethods).getFullList({
      filter: `status = "active"`,
      sort: "-created",
    });
    return {
      ok: true as const,
      cards: rows.map((r) => ({
        id: r.id,
        brand: String(r.brand ?? ""),
        last4: String(r.last4 ?? ""),
        expMonth: Number(r.exp_month ?? 0),
        expYear: Number(r.exp_year ?? 0),
        isDefault: Boolean(r.is_default),
      })),
    };
  });

export const removeSavedCardFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { token: string; cardId: string })
  .handler(async ({ data }) => {
    const pb = await userPbFromToken(data.token);
    await pb.collection(PB_COLLECTIONS.customerPaymentMethods).update(data.cardId, { status: "removed" });
    return { ok: true as const };
  });

export const setDefaultCardFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { token: string; cardId: string })
  .handler(async ({ data }) => {
    const pb = await userPbFromToken(data.token);
    const rows = await pb.collection(PB_COLLECTIONS.customerPaymentMethods).getFullList({
      filter: `status = "active"`,
    });
    for (const r of rows) {
      await pb.collection(PB_COLLECTIONS.customerPaymentMethods).update(r.id, { is_default: r.id === data.cardId });
    }
    return { ok: true as const };
  });
