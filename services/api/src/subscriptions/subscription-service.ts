/**
 * Subscription lifecycle state machine.
 *
 * LOCKED RULES:
 * - Monthly in advance; 14-day trial; 7-day grace after a failed renewal;
 *   new orders disabled after grace; historical orders stay read-only after
 *   cancellation.
 * - Plans differ by SOFTWARE FEATURES, never fees. Nothing here may gate
 *   basic order intake, payments, receiving orders, QR/counter/waiter
 *   ordering, group orders, delivery or KYC — those are unconditioned.
 * - Starter R399 is validated; Growth R799 / Business R1499 are proposed,
 *   unvalidated, configurable; Enterprise is custom pricing.
 */

import { SUBSCRIPTION_PLANS, SUBSCRIPTION_RULES } from "@munchmap/types";

export type SubscriptionState = "trial" | "active" | "past_due" | "grace" | "cancelled" | "expired";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface SubscriptionTimelineInput {
  state: SubscriptionState;
  currentPeriodEnd: string | null;
  graceEndsAt: string | null;
  now?: number;
}

export interface SubscriptionTimeline {
  /** May the restaurant create NEW orders? (Feature gating is still disallowed — this is purely the billing-failure path.) */
  newOrdersAllowed: boolean;
  /** Read-only history remains accessible in every state. */
  historyReadable: true;
  effectiveState: SubscriptionState;
  daysIntoGrace: number;
}

/**
 * Derives the effective billing state. Billing failure never blocks order
 * intake during trial/active/grace — only after grace ends.
 */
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
        graceEnd = (Number.isFinite(periodEnd) ? periodEnd : now) + SUBSCRIPTION_RULES.graceDays * DAY_MS;
        effective = now < graceEnd ? "grace" : "expired";
      }
    }
  }
  if (input.state === "cancelled" || input.state === "expired") {
    effective = input.state;
  }

  const daysIntoGrace = effective === "grace" && Number.isFinite(graceEnd)
    ? Math.max(0, Math.ceil((graceEnd - now) / DAY_MS))
    : 0;

  const newOrdersAllowed = effective === "trial" || effective === "active" || effective === "grace" || effective === "past_due";
  return { newOrdersAllowed, historyReadable: true, effectiveState: effective, daysIntoGrace };
}

/**
 * What each plan unlocks (software features only). Order intake, payments,
 * receiving orders, QR/counter/waiter ordering, group orders, delivery and
 * KYC are NEVER plan-gated — they are always available.
 */
export function planFeatures(planId: string): string[] {
  const plan = SUBSCRIPTION_PLANS.find((p) => p.id === planId);
  return plan?.softwareFeatures ?? [];
}

export function isProposedPlan(planId: string): boolean {
  const plan = SUBSCRIPTION_PLANS.find((p) => p.id === planId);
  return plan ? !plan.validated : false;
}
