/**
 * Subscription billing lifecycle (iteration 2 — org-anchored, persisted).
 *
 * LOCKED RULES:
 * - Org-anchored billing (one subscription per ORGANISATION, not location).
 * - Monthly in advance; 14-day trial; 7-day grace after a failed renewal
 *   (restaurant can operate, warnings shown); after grace — new orders
 *   disabled until payment succeeds.
 * - Reactivation restores access immediately.
 * - Cancellation: access until the paid period ends; historical orders stay
 *   read-only afterwards.
 * - Plans differ by software features, never fees. Basic order intake is
 *   gated ONLY by the billing-failure path after grace — never by plan tier.
 *
 * Billing charges use the Paystack adapter in mock mode for tests
 * (recurring card charge / subscription). Starter R399 validated; Growth
 * R799 / Business R1499 proposed+configurable; Enterprise custom.
 */

import { PB_COLLECTIONS, SUBSCRIPTION_PLANS } from "@munchmap/types";
import type PocketBase from "pocketbase";
import type { PaystackClient } from "../payments/paystack.js";

export type SubscriptionState = "trial" | "active" | "past_due" | "grace" | "cancelled" | "expired";

const DAY_MS = 24 * 60 * 60 * 1000;
export const TRIAL_DAYS = 14;
export const GRACE_DAYS = 7;

export class SubscriptionError extends Error {
  constructor(
    public readonly code: string,
    message?: string,
  ) {
    super(message ?? code);
  }
}

export interface SubscriptionRecordLike {
  id: string;
  organisation: string;
  restaurant?: string;
  plan_id: string;
  status: SubscriptionState;
  price_cents: number;
  trial_ends_at?: string;
  current_period_start?: string;
  current_period_end?: string;
  grace_ends_at?: string;
  orders_disabled: boolean;
  cancel_at_period_end: boolean;
}

// ---------------------------------------------------------------------------
// persistence-level lifecycle
// ---------------------------------------------------------------------------

/** Starts a 14-day trial for an organisation (monthly in advance, R399 Starter). */
export async function startTrial(
  pb: PocketBase,
  opts: { organisationId: string; restaurantId?: string; planId?: "starter" | "growth" | "business"; now?: number },
): Promise<SubscriptionRecordLike> {
  const planId = opts.planId ?? "starter";
  const plan = SUBSCRIPTION_PLANS.find((p) => p.id === planId);
  if (!plan || plan.id === "enterprise") throw new SubscriptionError("invalid_plan");
  const existing = await pb
    .collection(PB_COLLECTIONS.subscriptions)
    .getList(1, 1, { filter: `organisation = "${opts.organisationId}"`, requestKey: null });
  if (existing.items.length > 0) throw new SubscriptionError("subscription_exists");

  const now = opts.now ?? Date.now();
  const record = await pb.collection(PB_COLLECTIONS.subscriptions).create({
    organisation: opts.organisationId,
    restaurant: opts.restaurantId ?? "",
    plan_id: planId,
    status: "trial",
    billing_cycle: "monthly",
    price_cents: plan.monthlyPriceCents,
    trial_ends_at: new Date(now + TRIAL_DAYS * DAY_MS).toISOString(),
    current_period_start: new Date(now).toISOString(),
    current_period_end: new Date(now + TRIAL_DAYS * DAY_MS).toISOString(),
    orders_disabled: false,
    cancel_at_period_end: false,
  });
  return record as unknown as SubscriptionRecordLike;
}

/** Successful renewal/first charge → active for one month in advance. */
export async function chargeSubscription(
  pb: PocketBase,
  paystack: PaystackClient | null,
  subscriptionId: string,
  now: number = Date.now(),
): Promise<SubscriptionRecordLike> {
  const sub = (await pb.collection(PB_COLLECTIONS.subscriptions).getOne(subscriptionId)) as unknown as SubscriptionRecordLike;
  // paystack=null → offline mock billing (tests); a client → real initialize.
  const result = paystack
    ? await paystack.initializeTransaction({
    email: `org-${sub.organisation}@billing.munchmap.example`,
    amountCents: sub.price_cents,
    currency: "ZAR",
    reference: `SUB_${sub.organisation}_${now.toString(36)}`,
      callbackUrl: "https://app.example.com/billing",
      bearerType: "account", // platform-side charge; not an order split
    })
    : null;
  void result; // mock in tests; real lifecycle driven by webhook in production

  const record = await pb.collection(PB_COLLECTIONS.subscriptions).update(subscriptionId, {
    status: "active",
    current_period_start: new Date(now).toISOString(),
    current_period_end: new Date(now + 30 * DAY_MS).toISOString(),
    grace_ends_at: "",
    orders_disabled: false,
  });
  return record as unknown as SubscriptionRecordLike;
}

/** Failed renewal → past_due; grace window opens (orders still allowed). */
export async function markRenewalFailed(
  pb: PocketBase,
  subscriptionId: string,
  now: number = Date.now(),
): Promise<SubscriptionRecordLike> {
  const sub = (await pb.collection(PB_COLLECTIONS.subscriptions).getOne(subscriptionId)) as unknown as SubscriptionRecordLike;
  // Grace follows the failed renewal (not the old period end): the restaurant
  // gets 7 more days of operation from the moment the payment failed.
  const graceEnd = now + GRACE_DAYS * DAY_MS;
  const record = await pb.collection(PB_COLLECTIONS.subscriptions).update(subscriptionId, {
    status: "past_due",
    grace_ends_at: new Date(graceEnd).toISOString(),
    orders_disabled: false, // grace: operating with warnings
  });
  return record as unknown as SubscriptionRecordLike;
}

/** Grace elapsed → orders disabled until payment succeeds. */
export async function disableAfterGrace(
  pb: PocketBase,
  subscriptionId: string,
  now: number = Date.now(),
): Promise<SubscriptionRecordLike> {
  const sub = (await pb.collection(PB_COLLECTIONS.subscriptions).getOne(subscriptionId)) as unknown as SubscriptionRecordLike;
  const graceEnd = sub.grace_ends_at ? new Date(sub.grace_ends_at).getTime() : now;
  if (now < graceEnd) throw new SubscriptionError("still_in_grace");
  const record = await pb.collection(PB_COLLECTIONS.subscriptions).update(subscriptionId, {
    status: "expired",
    orders_disabled: true,
  });
  return record as unknown as SubscriptionRecordLike;
}

/** Reactivation restores access immediately. */
export async function reactivateSubscription(
  pb: PocketBase,
  subscriptionId: string,
  now: number = Date.now(),
): Promise<SubscriptionRecordLike> {
  return chargeSubscription(pb, null, subscriptionId, now);
}

/** Cancellation: access until the paid period ends; history stays readable. */
export async function cancelSubscription(
  pb: PocketBase,
  subscriptionId: string,
): Promise<SubscriptionRecordLike> {
  const record = await pb.collection(PB_COLLECTIONS.subscriptions).update(subscriptionId, {
    cancel_at_period_end: true,
    status: "cancelled",
  });
  return record as unknown as SubscriptionRecordLike;
}

// ---------------------------------------------------------------------------
// order gate
// ---------------------------------------------------------------------------

/**
 * Billing gate for order creation: returns true when NEW orders are blocked
 * (only after grace expiry — trial/active/grace/past_due all allow intake).
 * Cancelling never blocks history reading.
 */
export async function areNewOrdersDisabled(pb: PocketBase, organisationId: string): Promise<boolean> {
  const subs = await pb
    .collection(PB_COLLECTIONS.subscriptions)
    .getList(1, 1, { filter: `organisation = "${organisationId}"`, requestKey: null });
  const sub = subs.items[0];
  if (!sub) return false; // no subscription record: trial-less default allows intake
  return Boolean(sub.orders_disabled);
}

// ---------------------------------------------------------------------------
// pure timeline evaluation (kept from iteration 1)
// ---------------------------------------------------------------------------

export interface SubscriptionTimelineInput {
  state: SubscriptionState;
  currentPeriodEnd: string | null;
  graceEndsAt: string | null;
  now?: number;
}

export interface SubscriptionTimeline {
  newOrdersAllowed: boolean;
  historyReadable: true;
  effectiveState: SubscriptionState;
  daysIntoGrace: number;
}

export function evaluateSubscriptionTimeline(input: SubscriptionTimelineInput): SubscriptionTimeline {
  const now = input.now ?? Date.now();
  let effective: SubscriptionState = input.state;
  let graceEnd = input.graceEndsAt ? new Date(input.graceEndsAt).getTime() : NaN;
  const periodEnd = input.currentPeriodEnd ? new Date(input.currentPeriodEnd).getTime() : NaN;

  if (input.state === "past_due") {
    if (Number.isFinite(graceEnd) && now < graceEnd) {
      effective = "grace";
    } else {
      effective = "expired";
      if (!Number.isFinite(graceEnd)) {
        graceEnd = (Number.isFinite(periodEnd) ? periodEnd : now) + GRACE_DAYS * DAY_MS;
        effective = now < graceEnd ? "grace" : "expired";
      }
    }
  }

  const daysIntoGrace = effective === "grace" && Number.isFinite(graceEnd)
    ? Math.max(0, Math.ceil((graceEnd - now) / DAY_MS))
    : 0;

  const newOrdersAllowed = effective === "trial" || effective === "active" || effective === "grace" || effective === "past_due";
  return { newOrdersAllowed, historyReadable: true, effectiveState: effective, daysIntoGrace };
}

export function planFeatures(planId: string): string[] {
  const plan = SUBSCRIPTION_PLANS.find((p) => p.id === planId);
  return plan?.softwareFeatures ?? [];
}

export function isProposedPlan(planId: string): boolean {
  const plan = SUBSCRIPTION_PLANS.find((p) => p.id === planId);
  return plan ? !plan.validated : false;
}
