/**
 * Payment service — persistence-level flows over PocketBase.
 *
 * - initializeOrderPayment: Paystack init (mock) with the all-proportional
 *   split computed from the persisted order (pass-through sits in MunchMap's
 *   share).
 * - processChargeSuccessWebhook: verifies signature, then verifies the
 *   charged amount matches the order total BEFORE writing the payment
 *   (official's bug — must not repeat), records the ACTUAL fee, writes
 *   payment_breakdowns incl. delivery pass-through fields, flips the order
 *   to paid.
 * - refundOrderPayment: post-settlement refund via Paystack (mock) → refunds
 *   row with mechanism → clawback/order_adjustments record → fee_ledger
 *   adjustment rows ONLY for fee lines that are refundable for the cause
 *   (R6 / coordination non-refundable rules enforced; pass-through never
 *   refunded).
 */

import { PB_COLLECTIONS } from "@munchmap/types";
import type PocketBase from "pocketbase";
import type { PaystackClient } from "./paystack.js";
import {
  computeRefundPlan,
  type RefundCause,
} from "./refund-rules.js";
import { allocateCreditsToShares } from "./pass-through.js";
import { reverseChampionCredits } from "../credits/champion-credits.js";

export class PaymentServiceError extends Error {
  constructor(
    public readonly code: string,
    message?: string,
  ) {
    super(message ?? code);
  }
}

// ---------------------------------------------------------------------------
// split reconstruction from the persisted order
// ---------------------------------------------------------------------------

export interface OrderLike {
  id: string;
  restaurant: string;
  order_reference: string;
  channel: string;
  delivery_mode: string;
  champion_user?: string;
  food_subtotal_post_discount_cents: number;
  delivery_cents: number;
  low_order_fee_cents: number;
  coordination_fee_total_cents: number;
  fees_total_cents: number;
  credits_applied_cents: number;
  delivery_processing_fee_cents: number;
  order_total_cents: number;
}

/**
 * Reconstructs the all-proportional split from the persisted order.
 * MunchMap's share = fees + delivery (Uber Direct) + delivery pass-through.
 * Restaurant's share = post-discount food + delivery (own courier).
 * Paystack charge = order_total − credits applied (credits are a tender).
 */
export function buildSplitFromOrder(order: OrderLike): {
  subaccountAmountCents: number;
  mainAccountAmountCents: number;
  chargeCents: number;
} {
  const restaurantShare =
    order.food_subtotal_post_discount_cents +
    (order.delivery_mode === "restaurant_courier" ? order.delivery_cents : 0);
  const munchmapShare =
    order.fees_total_cents +
    (order.delivery_mode === "uber_direct" ? order.delivery_cents : 0) +
    order.delivery_processing_fee_cents;
  const charge = Math.max(0, order.order_total_cents - order.credits_applied_cents);
  const subaccount = Math.min(restaurantShare, charge);
  return {
    subaccountAmountCents: subaccount,
    mainAccountAmountCents: charge - subaccount,
    chargeCents: charge,
  };
}

// ---------------------------------------------------------------------------
// initialize payment
// ---------------------------------------------------------------------------

export interface InitializePaymentResult {
  paymentId: string;
  reference: string;
  authorizationUrl: string | null;
  mock: boolean;
  split: { subaccountAmountCents: number; mainAccountAmountCents: number; chargeCents: number };
}

export async function initializeOrderPayment(
  pb: PocketBase,
  paystack: PaystackClient,
  order: OrderLike,
  opts: { customerEmail: string; callbackUrl: string; restaurantSubaccountCode?: string; method?: "card" | "eft" | "international" },
): Promise<InitializePaymentResult> {
  const split = buildSplitFromOrder(order);
  if (split.chargeCents <= 0) {
    throw new PaymentServiceError("nothing_to_charge", "credits cover the full order total");
  }
  const reference = `PM_${order.order_reference}_${Date.now().toString(36)}`;

  const init = await paystack.initializeTransaction({
    email: opts.customerEmail,
    amountCents: split.chargeCents,
    currency: "ZAR",
    reference,
    callbackUrl: opts.callbackUrl,
    bearerType: "all-proportional",
    subaccountCode: split.subaccountAmountCents > 0 ? opts.restaurantSubaccountCode : undefined,
    splits:
      split.subaccountAmountCents > 0 && opts.restaurantSubaccountCode
        ? [{ subaccount: opts.restaurantSubaccountCode, amount: split.subaccountAmountCents }]
        : undefined,
    metadata: { type: "order", orderId: order.id, orderReference: order.order_reference },
  });

  const payment = await pb.collection(PB_COLLECTIONS.payments).create({
    order: order.id,
    restaurant: order.restaurant,
    provider: paystack.isMock ? "paystack_mock" : "paystack",
    paystack_reference: reference,
    amount_cents: split.chargeCents,
    currency: "ZAR",
    status: "initialized",
    credits_applied_cents: order.credits_applied_cents,
    split: { ...split, bearer_type: "all-proportional", order_total_cents: order.order_total_cents },
  });

  return {
    paymentId: payment.id,
    reference,
    authorizationUrl: init.authorizationUrl,
    mock: init.mock,
    split,
  };
}

// ---------------------------------------------------------------------------
// webhook processing
// ---------------------------------------------------------------------------

export type WebhookOutcome =
  | { handled: "charge_success"; paymentId: string; actualFeeCents: number; varianceCents: number }
  | { handled: "amount_mismatch_rejected"; expectedCents: number; receivedCents: number; paymentId: string }
  | { handled: "ignored"; event: string }
  | { handled: "invalid_signature" }
  | { handled: "unknown_payment"; reference: string };

/**
 * Processes a Paystack webhook (raw body + signature).
 *
 * AMOUNT CHECK BEFORE WRITE: for charge.success, the charged amount must
 * match the persisted order's expected Paystack charge. On mismatch the
 * payment row is marked failed and nothing is written as success.
 */
export async function processChargeSuccessWebhook(
  pb: PocketBase,
  paystack: PaystackClient,
  rawBody: Buffer,
  signature: string,
): Promise<WebhookOutcome> {
  if (!paystack.verifyWebhookSignature(rawBody, signature)) {
    return { handled: "invalid_signature" };
  }
  const event = JSON.parse(rawBody.toString("utf8")) as {
    event?: string;
    data?: { reference?: string; amount?: number; fees?: number };
  };

  if (event.event !== "charge.success") {
    return { handled: "ignored", event: event.event ?? "(none)" };
  }
  const reference = event.data?.reference;
  if (!reference) return { handled: "ignored", event: "charge.success without reference" };

  const payments = await pb
    .collection(PB_COLLECTIONS.payments)
    .getList(1, 1, { filter: `paystack_reference = "${reference}"`, requestKey: null });
  const payment = payments.items[0];
  if (!payment) return { handled: "unknown_payment", reference };

  const order = (await pb.collection(PB_COLLECTIONS.orders).getOne(String(payment.order), {
    requestKey: null,
  })) as unknown as OrderLike;
  const expected = buildSplitFromOrder(order);

  // --- the locked amount check: BEFORE any success write ---
  const received = Number(event.data?.amount ?? 0);
  if (received !== expected.chargeCents) {
    await pb.collection(PB_COLLECTIONS.payments).update(payment.id, {
      status: "failed",
      failure_reason: `amount mismatch: expected ${expected.chargeCents}, received ${received}`,
    });
    return { handled: "amount_mismatch_rejected", expectedCents: expected.chargeCents, receivedCents: received, paymentId: payment.id };
  }

  // --- record the ACTUAL fee (verify/webhook data; never 2.9%+R1 guess) ---
  const actualFeeCents = await resolveActualFeeCents(paystack, reference, Number(event.data?.fees ?? 0));

  const alloc = allocateFeeBearing(expected, actualFeeCents);
  const varianceCents = actualFeeCents - estimateFeeForVariance(order);

  await pb.collection(PB_COLLECTIONS.payments).update(payment.id, {
    status: "success",
    paystack_fee_cents: actualFeeCents,
    fee_restaurant_bearer_cents: alloc.restaurantBearerCents,
    fee_munchmap_bearer_cents: alloc.munchmapBearerCents,
    paid_at: new Date().toISOString(),
  });

  await writeBreakdownLegs(pb, order, payment.id, expected, actualFeeCents, alloc, varianceCents);

  await pb.collection(PB_COLLECTIONS.orders).update(order.id, { payment_status: "paid" });
  return { handled: "charge_success", paymentId: payment.id, actualFeeCents, varianceCents };
}

async function resolveActualFeeCents(paystack: PaystackClient, reference: string, webhookFees: number): Promise<number> {
  if (webhookFees > 0) return webhookFees;
  try {
    const verify = await paystack.verifyTransaction(reference);
    return verify.feesCents;
  } catch {
    throw new PaymentServiceError("actual_fee_unavailable", "could not resolve the actual Paystack fee");
  }
}

function estimateFeeForVariance(order: OrderLike): number {
  // Pass-through estimate recorded at checkout (delivery-attributable part).
  return order.delivery_processing_fee_cents ?? 0;
}

/** all-proportional bearing, floored, remainder to the larger share. */
function allocateFeeBearing(split: { subaccountAmountCents: number; mainAccountAmountCents: number; chargeCents: number }, feeCents: number): { restaurantBearerCents: number; munchmapBearerCents: number } {
  if (split.chargeCents <= 0 || feeCents <= 0) {
    return { restaurantBearerCents: 0, munchmapBearerCents: 0 };
  }
  let restaurant = Math.min(Math.floor((feeCents * split.subaccountAmountCents) / split.chargeCents), feeCents);
  const mainFloor = Math.min(Math.floor((feeCents * split.mainAccountAmountCents) / split.chargeCents), feeCents);
  const remainder = feeCents - restaurant - mainFloor;
  if (remainder > 0 && split.subaccountAmountCents > split.mainAccountAmountCents) restaurant += remainder;
  return { restaurantBearerCents: restaurant, munchmapBearerCents: feeCents - restaurant };
}

async function writeBreakdownLegs(
  pb: PocketBase,
  order: OrderLike,
  paymentId: string,
  split: { subaccountAmountCents: number; mainAccountAmountCents: number; chargeCents: number },
  actualFeeCents: number,
  alloc: { restaurantBearerCents: number; munchmapBearerCents: number },
  varianceCents: number,
): Promise<void> {
  const credits = allocateCreditsToShares({
    creditsAppliedCents: order.credits_applied_cents,
    munchmapFeesCents: order.fees_total_cents,
    deliveryCents: order.delivery_mode === "uber_direct" ? order.delivery_cents : 0,
    foodSubtotalCents: order.food_subtotal_post_discount_cents,
  });

  const legs: Record<string, unknown>[] = [
    { leg: "restaurant_food", amount_cents: order.food_subtotal_post_discount_cents - credits.appliedToFoodCents },
    { leg: "munchmap_fees", amount_cents: order.fees_total_cents - credits.appliedToFeesCents },
  ];
  if (order.delivery_mode === "uber_direct" && order.delivery_cents > 0) {
    legs.push({ leg: "munchmap_delivery", amount_cents: order.delivery_cents - credits.appliedToDeliveryCents });
  }
  if (order.delivery_mode === "restaurant_courier" && order.delivery_cents > 0) {
    legs.push({ leg: "restaurant_delivery", amount_cents: order.delivery_cents });
  }
  if (order.credits_applied_cents > 0) {
    legs.push({ leg: "credits_tender", amount_cents: order.credits_applied_cents });
    legs.push({
      leg: "restaurant_topup_from_credits",
      amount_cents: Math.min(credits.appliedToFoodCents, split.subaccountAmountCents === 0 ? order.food_subtotal_post_discount_cents : 0),
    });
  }
  legs.push({ leg: "card_amount", amount_cents: split.chargeCents });
  legs.push({ leg: "paystack_fee_restaurant", amount_cents: alloc.restaurantBearerCents });
  legs.push({ leg: "paystack_fee_munchmap", amount_cents: alloc.munchmapBearerCents });

  for (const leg of legs) {
    await pb.collection(PB_COLLECTIONS.paymentBreakdowns).create({
      order: order.id,
      restaurant: order.restaurant,
      payment: paymentId,
      ...leg,
    });
  }

  // Delivery pass-through fields on the pass-through leg (NOT fee_ledger).
  if (order.delivery_processing_fee_cents > 0) {
    await pb.collection(PB_COLLECTIONS.paymentBreakdowns).create({
      order: order.id,
      restaurant: order.restaurant,
      payment: paymentId,
      leg: "delivery_processing_pass_through",
      amount_cents: order.delivery_processing_fee_cents,
      settled_via: "munchmap_share_all_proportional",
      note: "separate checkout line; not fee_ledger revenue",
      processing_fee_pass_through_scope: "delivery_only",
      processing_fee_delivery_calculated_cents: order.delivery_processing_fee_cents,
      processing_fee_delivery_actual_cents: Math.max(0, order.delivery_processing_fee_cents + varianceCents),
      processing_fee_delivery_variance_cents: varianceCents,
      delivery_processing_fee_customer_cents: order.delivery_processing_fee_cents,
      pass_through_disclosure_version: "2026-12-31.1",
    });
  }
}

// ---------------------------------------------------------------------------
// refunds (post-settlement)
// ---------------------------------------------------------------------------

export interface RefundOrderResult {
  refundId: string;
  mechanism: string;
  refundedCents: number;
  feeAdjustmentCents: number;
  clawbackAdjustmentId?: string;
}

/**
 * Post-settlement refund flow. `settled` selects the mechanism ladder
 * (paystack_refund before settlement; paystack_reversal/clawback after).
 * Fee adjustments are written ONLY for refundable lines per the locked
 * rules; R6 / coordination / pass-through stay put otherwise.
 */
export async function refundOrderPayment(
  pb: PocketBase,
  paystack: PaystackClient,
  opts: {
    orderId: string;
    cause: RefundCause;
    initiatedBy: string;
    settled: boolean;
    delivered?: boolean;
    uberFailed?: boolean;
    itemUnavailableShareCents?: number;
  },
): Promise<RefundOrderResult> {
  const order = (await pb.collection(PB_COLLECTIONS.orders).getOne(opts.orderId, { requestKey: null })) as unknown as OrderLike;
  const payment = await pb
    .collection(PB_COLLECTIONS.payments)
    .getFirstListItem(`order = "${opts.orderId}" && status = "success"`, { requestKey: null })
    .catch(() => null);
  if (!payment) throw new PaymentServiceError("no_successful_payment");

  const plan = computeRefundPlan({
    cause: opts.cause,
    foodSubtotalPostDiscountCents: order.food_subtotal_post_discount_cents,
    deliveryCents: order.delivery_cents,
    lowOrderFeeCents: order.low_order_fee_cents,
    coordinationFeeCents: order.coordination_fee_total_cents,
    deliveryProcessingFeeCents: order.delivery_processing_fee_cents,
    delivered: opts.delivered,
    uberFailed: opts.uberFailed,
  });

  // For item_unavailable we refund only the pro-rata food share supplied.
  const foodDecision = plan.decisions.food!;
  const foodRefund =
    opts.itemUnavailableShareCents !== undefined && foodDecision.portion === "share"
      ? Math.min(opts.itemUnavailableShareCents, order.food_subtotal_post_discount_cents)
      : plan.foodRefundCents;
  const totalRefundCents =
    foodRefund + plan.deliveryRefundCents + plan.lowOrderFeeRefundCents + plan.coordinationFeeRefundCents + plan.passThroughRefundCents;

  // 1. Paystack refund (mock in tests). Post-settlement uses reversal/clawback.
  const mechanism = opts.settled ? (paystack.isMock ? "clawback" : "paystack_reversal") : "paystack_refund";
  let paystackRefundId = "";
  if (totalRefundCents > 0 && !opts.settled) {
    const result = await paystack.createRefund({
      paystackReference: String(payment.paystack_reference),
      amountCents: totalRefundCents,
      merchantNote: `refund (${opts.cause})`,
    });
    paystackRefundId = result.id;
  }

  // 2. refunds row with mechanism.
  const refund = await pb.collection(PB_COLLECTIONS.refunds).create({
    order: order.id,
    restaurant: order.restaurant,
    payment: payment.id,
    paystack_refund_id: paystackRefundId,
    amount_cents: totalRefundCents,
    reason: opts.cause,
    status: opts.settled ? "processed" : "pending",
    initiated_by: opts.initiatedBy,
    initiated_at: new Date().toISOString(),
    mechanism,
  });

  // 3. clawback / adjustment record on the order (append-only history).
  let clawbackAdjustmentId: string | undefined;
  const adjustment = await pb.collection(PB_COLLECTIONS.orderAdjustments).create({
    order: order.id,
    restaurant: order.restaurant,
    adjustment_type: "refund",
    amount_cents: -totalRefundCents,
    reason: `refund via ${mechanism} (${opts.cause})`,
    payload: {
      mechanism,
      refundId: refund.id,
      plan: plan.decisions,
      breakdown: {
        food: foodRefund,
        delivery: plan.deliveryRefundCents,
        lowOrderFee: plan.lowOrderFeeRefundCents,
        coordinationFee: plan.coordinationFeeRefundCents,
        passThrough: plan.passThroughRefundCents,
      },
    },
    created_by: opts.initiatedBy,
  });
  clawbackAdjustmentId = adjustment.id;

  // 4. fee_ledger adjustment rows — ONLY for refundable fee lines.
  let feeAdjustmentCents = 0;
  if (plan.lowOrderFeeRefundCents > 0) {
    await createFeeAdjustment(pb, order.id, order.restaurant, "LOW_ORDER_FEE", -plan.lowOrderFeeRefundCents, opts.cause);
    feeAdjustmentCents += plan.lowOrderFeeRefundCents;
  }
  if (plan.coordinationFeeRefundCents > 0) {
    await createFeeAdjustment(pb, order.id, order.restaurant, "GROUP_ORDER_COORDINATION_FEE", -plan.coordinationFeeRefundCents, opts.cause);
    feeAdjustmentCents += plan.coordinationFeeRefundCents;
  }

  // 5. order payment status + champion credit reversal on refund.
  await pb.collection(PB_COLLECTIONS.orders).update(order.id, { payment_status: "refunded" });
  if (order.champion_user) {
    await reverseChampionCredits(pb, {
      userId: String(order.champion_user),
      orderId: order.id,
      reason: `order refunded (${opts.cause})`,
    }).catch(() => undefined);
  }

  return {
    refundId: refund.id,
    mechanism,
    refundedCents: totalRefundCents,
    feeAdjustmentCents,
    clawbackAdjustmentId,
  };
}

async function createFeeAdjustment(
  pb: PocketBase,
  orderId: string,
  restaurantId: string,
  identifier: string,
  amountCents: number,
  cause: string,
): Promise<void> {
  await pb.collection(PB_COLLECTIONS.feeLedger).create({
    order: orderId,
    restaurant: restaurantId,
    fee_identifier: identifier,
    amount_cents: amountCents,
    charged: false,
    belongs_to: identifier === "RESTAURANT_COMMISSION" ? "restaurant" : "munchmap",
    basis: `adjustment: refund of refundable fee line (${cause})`,
    refundable: false,
    source: "adjustment",
  });
}

// ---------------------------------------------------------------------------
// Subscription renewals via Paystack webhooks (iteration-8 §3)
// ---------------------------------------------------------------------------

export interface SubscriptionWebhookOutcome {
  outcome: "renewal_paid" | "renewal_failed_grace" | "subscription_cancelled" | "amount_mismatch_rejected" | "duplicate_ignored" | "unknown_subscription" | "logged_no_op";
  subscriptionId?: string;
}

/**
 * Handles subscription-lifecycle webhook events. Signature verification
 * happens in processChargeSuccessWebhook for charge.success; for the
 * subscription events here the caller MUST verify the signature first (same
 * HMAC-SHA512 rule) — this function assumes a verified body.
 *
 * Events handled (Paystack current naming):
 *   - charge.success (metadata.type = "subscription") → renewal paid
 *   - invoice.update (payment_failed) → grace window opens
 *   - subscription.disable → cancelled
 *   - anything else → logged no-op (never errors)
 *
 * Idempotency: every delivery is recorded in webhook_events keyed by the
 * event id; duplicates no-op.
 */
export async function processSubscriptionWebhook(
  pb: PocketBase,
  paystack: PaystackClient,
  rawBody: Buffer,
  signature: string,
): Promise<SubscriptionWebhookOutcome> {
  if (!paystack.verifyWebhookSignature(rawBody, signature)) {
    return { outcome: "logged_no_op" };
  }
  const event = JSON.parse(rawBody.toString("utf8")) as {
    event?: string;
    id?: string | number;
    data?: {
      reference?: string;
      amount?: number;
      metadata?: { type?: string; subscriptionId?: string };
      subscription?: { subscription_code?: string };
      authorization?: Record<string, unknown>;
    };
  };
  const eventId = String(event.id ?? `${event.event}:${event.data?.reference ?? ""}`);
  if (!event.event) return { outcome: "logged_no_op" };

  // Idempotency gate — duplicates no-op BEFORE any write.
  try {
    await pb.collection(PB_COLLECTIONS.webhookEvents).create({
      event_id: eventId,
      event_type: event.event,
      reference: event.data?.reference ?? "",
      payload_summary: { reference: event.data?.reference ?? "", amount: event.data?.amount ?? null },
      outcome: "processed",
    });
  } catch (error) {
    // PB SDK v0.26: the raw body sits on error.data (older: error.response.data).
    const err = error as { data?: { data?: Record<string, { code?: string }> }; response?: { data?: { data?: Record<string, { code?: string }> } } };
    const body = err.data?.data ?? err.response?.data?.data;
    if (body && Object.values(body).some((v) => v.code === "validation_not_unique")) {
      return { outcome: "duplicate_ignored" };
    }
    throw error;
  }

  const subscriptionId = event.data?.metadata?.subscriptionId ?? "";
  const findSubscription = async () => {
    if (subscriptionId) {
      const byId = await pb.collection(PB_COLLECTIONS.subscriptions).getOne(subscriptionId, { requestKey: null }).catch(() => null);
      if (byId) return byId;
    }
    return pb
      .collection(PB_COLLECTIONS.subscriptions)
      .getList(1, 1, { filter: `plan_id != ""`, requestKey: null })
      .then((r) => r.items[0] ?? null); // single-org pilot fallback; scoped by metadata in production
  };

  // 1. renewal paid: charge.success carrying a subscription reference
  if (event.event === "charge.success" && event.data?.metadata?.type === "subscription") {
    const sub = await findSubscription();
    if (!sub) return { outcome: "unknown_subscription" };
    // Amount verification BEFORE the success write (same rule as orders).
    const expected = Number(sub.price_cents ?? 0);
    const received = Number(event.data.amount ?? 0);
    if (expected > 0 && received !== expected) {
      await pb.collection(PB_COLLECTIONS.subscriptions).update(String(sub.id), { status: "past_due" });
      return { outcome: "amount_mismatch_rejected", subscriptionId: String(sub.id) };
    }
    const now = Date.now();
    await pb.collection(PB_COLLECTIONS.subscriptions).update(String(sub.id), {
      status: "active",
      current_period_start: new Date(now).toISOString(),
      current_period_end: new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString(),
      grace_ends_at: "",
      orders_disabled: false,
    });
    return { outcome: "renewal_paid", subscriptionId: String(sub.id) };
  }

  // 2. renewal failure: invoice.payment_failed, or invoice.update flagged failed
  const isRenewalFailure =
    event.event === "invoice.payment_failed" ||
    (event.event === "invoice.update" && (event.data as unknown as { payment_failed?: boolean })?.payment_failed === true);
  if (isRenewalFailure) {
    const sub = await findSubscription();
    if (!sub) return { outcome: "unknown_subscription" };
    await pb.collection(PB_COLLECTIONS.subscriptions).update(String(sub.id), {
      status: "past_due",
      // 7-day grace anchored to NOW (the failure moment) — iteration-2 logic
      grace_ends_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      orders_disabled: false,
    });
    return { outcome: "renewal_failed_grace", subscriptionId: String(sub.id) };
  }

  // 3. cancellation
  if (event.event === "subscription.disable") {
    const sub = await findSubscription();
    if (!sub) return { outcome: "unknown_subscription" };
    await pb.collection(PB_COLLECTIONS.subscriptions).update(String(sub.id), {
      status: "cancelled",
      cancel_at_period_end: true,
    });
    return { outcome: "subscription_cancelled", subscriptionId: String(sub.id) };
  }

  return { outcome: "logged_no_op" };
}
