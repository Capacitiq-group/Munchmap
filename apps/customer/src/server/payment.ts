/**
 * Card payment via Paystack (iteration 3 §5): initializeOrderPayment from
 * @munchmap/api against the persisted order. In Paystack MOCK mode the mock
 * charge is marked paid through the same processChargeSuccessWebhook the
 * live flow uses (a locally signed charge.success payload) — so the order
 * payment_status transitions to "paid" exactly like production would.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  getPocketbaseEnv,
  getPaystackConfig,
  initializeOrderPayment,
  PaymentServiceError,
  PaystackClient,
  processChargeSuccessWebhook,
  type OrderLike,
} from "@munchmap/api";
import { PB_COLLECTIONS, createUserClient, getSuperuserClient } from "@munchmap/types";

const inputSchema = z.object({
  orderId: z.string().min(1).max(30),
  token: z.string().min(1),
  method: z.enum(["card", "eft"]).default("card"),
});

export interface InitializePaymentOutcome {
  ok: boolean;
  code?: string;
  message?: string;
  mock?: boolean;
  authorizationUrl?: string | null;
  reference?: string;
  chargeCents?: number;
}

/** Verifies the caller is the order's champion or a participant. */
async function assertOrderAccess(
  userId: string,
  order: { champion_user?: unknown; id: string },
  pb: Awaited<ReturnType<typeof getSuperuserClient>>,
): Promise<boolean> {
  if (order.champion_user && String(order.champion_user) === userId) return true;
  const rows = await pb.collection(PB_COLLECTIONS.orderParticipants).getList(1, 1, {
    filter: `order = "${order.id}" && user = "${userId}"`,
    requestKey: null,
  });
  return rows.items.length > 0;
}

export const initializeOrderPaymentFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => inputSchema.parse(input))
  .handler(async ({ data }): Promise<InitializePaymentOutcome> => {
    const env = getPocketbaseEnv();
    const userPb = createUserClient(env, data.token);
    const auth = await userPb.collection(PB_COLLECTIONS.users).authRefresh().catch(() => null);
    if (!auth) return { ok: false, code: "not_authenticated", message: "Sign in to pay." };

    const pb = await getSuperuserClient(env);
    const order = await pb
      .collection(PB_COLLECTIONS.orders)
      .getOne(data.orderId, { requestKey: null })
      .catch(() => null);
    if (!order) return { ok: false, code: "order_not_found", message: "Order not found." };
    if (!(await assertOrderAccess(auth.record.id, order, pb))) {
      return { ok: false, code: "forbidden", message: "This order is not yours to pay." };
    }

    const paystack = new PaystackClient(getPaystackConfig());
    const appOrigin = process.env.PUBLIC_APP_URL ?? "http://localhost:3000";

    try {
      const result = await initializeOrderPayment(pb, paystack, order as unknown as OrderLike, {
        customerEmail: String(auth.record.email ?? "guest@munchmap.app"),
        callbackUrl: `${appOrigin.replace(/\/$/, "")}/order-status`,
        restaurantSubaccountCode: String(order.expand?.restaurant?.paystack_subaccount_code ?? "") || undefined,
        method: data.method,
      });

      if (result.mock) {
        // Mock mode: run the SAME webhook the live flow uses (locally signed)
        // so the order lands in payment_status=paid exactly like production.
        const rawBody = Buffer.from(
          JSON.stringify({
            event: "charge.success",
            data: { reference: result.reference, amount: result.split.chargeCents, fees: 0 },
          }),
        );
        const signature = (await import("node:crypto"))
          .createHmac("sha512", getPaystackConfig().secretKey)
          .update(rawBody)
          .digest("hex");
        await processChargeSuccessWebhook(pb, paystack, rawBody, signature);
        return { ok: true, mock: true, reference: result.reference, chargeCents: result.split.chargeCents };
      }
      return {
        ok: true,
        mock: false,
        authorizationUrl: result.authorizationUrl,
        reference: result.reference,
        chargeCents: result.split.chargeCents,
      };
    } catch (err) {
      if (err instanceof PaymentServiceError) {
        return { ok: false, code: err.code, message: err.message };
      }
      return { ok: false, code: "payment_failed", message: err instanceof Error ? err.message : "Payment failed." };
    }
  });
