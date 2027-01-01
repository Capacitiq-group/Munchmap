/**
 * The NUMO fee engine. Pure, deterministic, integer-cents only.
 *
 * Server-side: services/api MUST call this engine to compute fees and never
 * trust client-supplied fee amounts. The engine is the single source of
 * truth for fee identifiers, thresholds and bases.
 *
 * LOCKED RULES implemented here:
 * - RESTAURANT_COMMISSION always 0; INDIVIDUAL_SERVICE_FEE always 0
 *   (emitted as explicit zero-amount audit lines).
 * - LOW_ORDER_FEE R6 once per order when the consolidated POST-discount food
 *   subtotal is below R70 (7000c), delivery excluded. Marketplace channels
 *   only. Non-refundable.
 * - GROUP_ORDER_COORDINATION_FEE per participant on POST-discount food
 *   subtotal: <R80 -> R3, R80–R120 incl -> R4, >R120 -> R5. Group orders only.
 * - In-restaurant channels (QR_TABLE, DINE_IN, COUNTER, WAITER) and the
 *   reserved CATERING channel carry zero platform transaction fees.
 * - Delivery is excluded from every fee basis; it is passed through
 *   separately for settlement.
 * - One discount per order: a single group-level discount allocated
 *   proportionally by pre-discount food subtotal (remainder to largest
 *   share). Credits are a payment method, never a discount.
 */

import { allocateGroupDiscount, type DiscountParticipant } from "./discount.js";
import { coordinationFeeFromConfig } from "./market-config.js";
import type { MarketConfig } from "./market-config.js";
import { assertNonNegativeCents, formatZar } from "./money.js";
import type { FeeLine } from "./fee-ledger.js";
import {
  isInRestaurantChannel,
  isMarketplaceChannel,
  ORDER_CHANNELS,
  RESTAURANT_COMMISSION_RATE,
  INDIVIDUAL_SERVICE_FEE_CENTS,
  LOW_ORDER_FEE_CENTS,
  type Channel,
} from "./types.js";

export interface ComputeFeesInput {
  channel: Channel;
  /** Group orders charge the per-participant coordination fee. */
  isGroupOrder: boolean;
  /**
   * Participants with their PRE-discount food subtotal in cents. Single
   * orders pass exactly one participant. Delivery must NOT be included here.
   */
  participants: DiscountParticipant[];
  /**
   * The one allowed order-level discount in cents (restaurant-funded
   * promotion). 0 or undefined = no discount. Credits never go here.
   */
  orderDiscountCents?: number;
  /**
   * Delivery amount in cents. INFORMATIONAL ONLY — excluded from every fee
   * basis and from order totals until settlement adds it explicitly.
   */
  deliveryCents?: number;
}

export interface ParticipantFeeSummary {
  participantId: string;
  preDiscountFoodSubtotalCents: number;
  discountAllocationCents: number;
  postDiscountFoodSubtotalCents: number;
  coordinationFeeCents: number;
  /** This participant's share of the charged platform fees (excl. low-order fee, which is order-level). */
  participantFeeCents: number;
}

export interface ComputeFeesResult {
  feeLines: FeeLine[];
  participantFees: ParticipantFeeSummary[];
  totals: {
    foodSubtotalPreDiscountCents: number;
    discountTotalCents: number;
    foodSubtotalPostDiscountCents: number;
    deliveryCents: number;
    lowOrderFeeCents: number;
    coordinationFeeTotalCents: number;
    commissionCents: 0;
    individualServiceFeeCents: 0;
    /** Total NUMO fee revenue actually charged on this order. */
    feesTotalCents: number;
    /** post-discount food + delivery + charged fees. */
    orderTotalCents: number;
  };
  context: {
    channel: Channel;
    isGroupOrder: boolean;
    platformFeesApplicable: boolean;
    lowOrderFeeApplicable: boolean;
  };
}

export class FeeEngineError extends Error {}

function zeroAuditLines(): FeeLine[] {
  return [
    {
      identifier: "RESTAURANT_COMMISSION",
      amountCents: 0,
      charged: false,
      belongsTo: "RESTAURANT",
      basis: `locked at 0% commission on every plan (rate=${RESTAURANT_COMMISSION_RATE})`,
      refundable: false,
      source: "order_submission",
    },
    {
      identifier: "INDIVIDUAL_SERVICE_FEE",
      amountCents: 0,
      charged: false,
      belongsTo: "NUMO",
      basis: "no service fee on individual orders (locked at 0)",
      refundable: false,
      source: "order_submission",
    },
  ];
}

/**
 * Computes all fees for an order. Deterministic: identical inputs produce
 * identical outputs, so the result can be hashed/stored at submission and
 * diffed to produce adjustment records later.
 */
/**
 * Computes all fees for an order. `marketConfig` is REQUIRED — no fallback
 * defaults (iteration-10 §3.3): every threshold/fee/tier comes from
 * market_config; rules (identifiers, one-discount, allocation, immutability)
 * stay constants.
 */
export function computeOrderFees(input: ComputeFeesInput, marketConfig: MarketConfig): ComputeFeesResult {
  if (!ORDER_CHANNELS.includes(input.channel)) {
    throw new FeeEngineError(`unknown channel: ${String(input.channel)}`);
  }
  if (input.participants.length === 0) {
    throw new FeeEngineError("an order requires at least one participant");
  }

  const deliveryCents = assertNonNegativeCents(input.deliveryCents ?? 0, "deliveryCents");
  const orderDiscountCents = assertNonNegativeCents(
    input.orderDiscountCents ?? 0,
    "orderDiscountCents",
  );

  // One discount per order; allocated proportionally by pre-discount food
  // subtotal, remainder to largest share. This also validates that the
  // discount never exceeds the food total.
  const allocation = allocateGroupDiscount(input.participants, orderDiscountCents);

  const foodSubtotalPreDiscountCents = allocation.reduce(
    (sum, l) => sum + l.preDiscountFoodSubtotalCents,
    0,
  );
  const discountTotalCents = allocation.reduce((sum, l) => sum + l.discountAllocationCents, 0);
  const foodSubtotalPostDiscountCents = foodSubtotalPreDiscountCents - discountTotalCents;

  // Platform fees only ever apply to marketplace channels. In-restaurant
  // channels (QR_TABLE, DINE_IN, COUNTER, WAITER) and reserved CATERING
  // carry zero platform transaction fees.
  const platformFeesApplicable = isMarketplaceChannel(input.channel);

  const feeLines: FeeLine[] = [];

  // --- coordination fee (group orders, per participant, post-discount basis) ---
  let coordinationFeeTotalCents = 0;
  if (platformFeesApplicable && input.isGroupOrder) {
    for (const line of allocation) {
      const fee = coordinationFeeFromConfig(line.postDiscountFoodSubtotalCents, marketConfig);
      coordinationFeeTotalCents += fee;
      feeLines.push({
        identifier: "GROUP_ORDER_COORDINATION_FEE",
        amountCents: fee,
        charged: fee > 0,
        belongsTo: "NUMO",
        basis: `participant post-discount food subtotal ${formatZar(
          line.postDiscountFoodSubtotalCents,
        )} (delivery excluded)`,
        participantId: line.participantId,
        refundable: false,
        source: "order_submission",
      });
    }
  }

  // --- low-order fee (consolidated post-discount food subtotal, once per order) ---
  let lowOrderFeeCents = 0;
  if (platformFeesApplicable) {
    lowOrderFeeCents =
      foodSubtotalPostDiscountCents < marketConfig.low_order_fee_threshold_minor
        ? marketConfig.low_order_fee_amount_minor
        : 0;
    if (lowOrderFeeCents > 0) {
      feeLines.push({
        identifier: "LOW_ORDER_FEE",
        amountCents: lowOrderFeeCents,
        charged: true,
        belongsTo: "NUMO",
        basis: `consolidated post-discount food subtotal ${formatZar(
          foodSubtotalPostDiscountCents,
        )} < R70.00 (delivery excluded); non-refundable`,
        refundable: false,
        source: "order_submission",
      });
    }
  }

  // --- explicit zero audit lines: commission and individual service fee ---
  feeLines.push(...zeroAuditLines());

  const participantFees: ParticipantFeeSummary[] = allocation.map((line) => {
    const coordinationFeeCents =
      platformFeesApplicable && input.isGroupOrder
        ? coordinationFeeFromConfig(line.postDiscountFoodSubtotalCents, marketConfig)
        : 0;
    return {
      participantId: line.participantId,
      preDiscountFoodSubtotalCents: line.preDiscountFoodSubtotalCents,
      discountAllocationCents: line.discountAllocationCents,
      postDiscountFoodSubtotalCents: line.postDiscountFoodSubtotalCents,
      coordinationFeeCents,
      participantFeeCents: coordinationFeeCents,
    };
  });

  const feesTotalCents = coordinationFeeTotalCents + lowOrderFeeCents;
  const orderTotalCents = foodSubtotalPostDiscountCents + deliveryCents + feesTotalCents;

  return {
    feeLines,
    participantFees,
    totals: {
      foodSubtotalPreDiscountCents,
      discountTotalCents,
      foodSubtotalPostDiscountCents,
      deliveryCents,
      lowOrderFeeCents,
      coordinationFeeTotalCents,
      commissionCents: 0,
      individualServiceFeeCents: INDIVIDUAL_SERVICE_FEE_CENTS,
      feesTotalCents,
      orderTotalCents,
    },
    context: {
      channel: input.channel,
      isGroupOrder: input.isGroupOrder,
      platformFeesApplicable,
      lowOrderFeeApplicable: lowOrderFeeCents > 0,
    },
  };
}

export { isInRestaurantChannel, isMarketplaceChannel, LOW_ORDER_FEE_CENTS };
