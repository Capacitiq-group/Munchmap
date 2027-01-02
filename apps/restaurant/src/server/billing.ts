/**
 * Billing server functions (iteration 3).
 *
 * The subscription is anchored to the ORGANISATION; its list rule only
 * matches members through the optional `restaurant` field on the row, so the
 * read runs on the superuser client after the session + membership check.
 *
 * Payment methods: there is no payment-methods collection in the locked
 * schema and real Paystack vaulting is DEFERRED — savePaymentMethodFn
 * records a mock marker (`pcu_mock_<last4>`) on the subscription's
 * paystack_customer_code and returns the masked card for display only. No
 * charge is made and no card data is stored beyond the last four digits.
 */

import { createServerFn } from "@tanstack/react-start";
import { PB_COLLECTIONS, SUBSCRIPTION_PLANS } from "@numo/types";
import type { BillingOverviewDto, FnResult, SavePaymentMethodDto } from "../lib/api-types.js";
import { requireCapability, GuardError, fnError, fnOk, requireMembership, str, toFnError } from "./fn-kit.js";

const MOCK_PAYMENT_CODE_PREFIX = "pcu_mock_";

function parseMockPaymentCode(code: string): string | null {
  if (!code.startsWith(MOCK_PAYMENT_CODE_PREFIX)) return null;
  const last4 = code.slice(MOCK_PAYMENT_CODE_PREFIX.length, MOCK_PAYMENT_CODE_PREFIX.length + 4);
  return /^\d{4}$/.test(last4) ? `•••• ${last4}` : null;
}

export const billingOverviewFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<import("../lib/api-types.js").FnResult<BillingOverviewDto>> => {
    try {
      const guard = await requireCapability("subscription");
      const restaurant = await guard.suPb
        .collection(PB_COLLECTIONS.restaurants)
        .getOne(guard.restaurantId, { requestKey: null });
      const r = restaurant as unknown as Record<string, unknown>;
      const organisationId = str(r, "organisation");
      if (!organisationId) {
        return fnOk({ organisationName: null, role: guard.membership.role, subscription: null, paymentMethod: null });
      }

      const organisation = await guard.suPb
        .collection(PB_COLLECTIONS.organisations)
        .getOne(organisationId, { requestKey: null })
        .catch(() => null);

      const subRows = await guard.suPb
        .collection(PB_COLLECTIONS.subscriptions)
        .getList(1, 1, { filter: `organisation = "${organisationId}"`, requestKey: null });
      const sub = subRows.items[0] as unknown as Record<string, unknown> | undefined;

      return fnOk({
        organisationName: organisation ? str(organisation as unknown as Record<string, unknown>, "name") : null,
        // The signed-in member's role — drives the owner-only "Renew manually
        // (test)" button on the billing screen.
        role: guard.membership.role,
        subscription: sub
          ? {
              planId: str(sub, "plan_id"),
              status: str(sub, "status"),
              priceCents: Number(sub.price_cents ?? 0),
              trialEndsAt: sub.trial_ends_at ? String(sub.trial_ends_at) : null,
              currentPeriodStart: sub.current_period_start ? String(sub.current_period_start) : null,
              currentPeriodEnd: sub.current_period_end ? String(sub.current_period_end) : null,
              graceEndsAt: sub.grace_ends_at ? String(sub.grace_ends_at) : null,
              ordersDisabled: sub.orders_disabled === true,
              cancelAtPeriodEnd: sub.cancel_at_period_end === true,
            }
          : null,
        paymentMethod: sub
          ? (() => {
              const masked = parseMockPaymentCode(str(sub, "paystack_customer_code"));
              return masked ? { masked, mock: true as const } : null;
            })()
          : null,
      });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  },
);

export const savePaymentMethodFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    input as { last4: string; cardholderName?: string; expiryMonth?: string; expiryYear?: string },
  )
  .handler(async ({ data }): Promise<FnResult<SavePaymentMethodDto>> => {
    try {
      const guard = await requireCapability("subscription");
      const last4 = str(data as unknown as Record<string, unknown>, "last4").trim();
      if (!/^\d{4}$/.test(last4)) {
        return fnError("invalid_input", { last4: "Enter the card's last four digits." });
      }

      const restaurant = await guard.suPb
        .collection(PB_COLLECTIONS.restaurants)
        .getOne(guard.restaurantId, { requestKey: null });
      const organisationId = str(restaurant as unknown as Record<string, unknown>, "organisation");
      if (!organisationId) {
        return fnError("not_found", { organisation: "No organisation is linked to this restaurant yet." });
      }
      const subRows = await guard.suPb
        .collection(PB_COLLECTIONS.subscriptions)
        .getList(1, 1, { filter: `organisation = "${organisationId}"`, requestKey: null });
      const sub = subRows.items[0];
      if (!sub) {
        return fnError("not_found", { subscription: "No subscription exists for this organisation yet." });
      }

      // MOCK ONLY — real Paystack vaulting (customer + card tokens via the
      // Paystack API) is deferred. We store a display marker, not a chargeable
      // credential, and no charge is attempted.
      await guard.suPb.collection(PB_COLLECTIONS.subscriptions).update(sub.id, {
        paystack_customer_code: `${MOCK_PAYMENT_CODE_PREFIX}${last4}`,
      });
      return fnOk({ saved: true, masked: `•••• ${last4}`, mock: true });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  });

/** Plan catalogue for the billing screen (Starter live; Growth/Business coming). */
export const billingPlansFn = createServerFn({ method: "GET" }).handler(async () => {
  // Pure constants — safe to return as-is.
  return SUBSCRIPTION_PLANS;
});

/**
 * Manual renewal (iteration 6): PILOT WAIVER — no subscription rows are
 * created for pilot restaurants, so there is nothing to renew here. The
 * button on the billing screen is owner-only and disabled; this function
 * exists so the state surfaces honestly end-to-end:
 *  - non-owners get "forbidden" (owner-only action);
 *  - owners get the explicit "admin_only" error — the REAL manual renewal
 *    action lives in the admin app (admin_audit_log.subscription_paid /
 *    subscription_waiver); this portal only surfaces that state.
 * No billing mutation happens on this path at all.
 */
export const requestManualRenewalFn = createServerFn({ method: "POST" }).handler(
  async (): Promise<FnResult<{ acknowledged: false; action: "admin_app" }>> => {
    try {
      const guard = await requireCapability("subscription");
      if (guard.membership.role !== "owner") {
        return fnError("forbidden", { renewal: "Only owners can request a manual renewal." });
      }
      return fnError("admin_only", {
        renewal:
          "Admin-only during the pilot — the pilot waiver means no subscription billing runs. Renewals are performed in the NUMO admin app.",
      });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  },
);
