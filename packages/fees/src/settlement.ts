/**
 * Settlement and Paystack split computation.
 *
 * LOCKED RULES:
 * - Paystack split uses bearer_type "all-proportional" where supported:
 *   restaurants bear the processing cost on their share; MunchMap bears the
 *   processing cost on its fees. The ACTUAL Paystack fee returned per
 *   transaction must be recorded (payments.paystack_fee_cents); never
 *   hardcode 2.9% + R1 for accounting.
 * - Uber Direct: MunchMap collects delivery in its share and pays Uber
 *   separately. Uber is NOT a Paystack subaccount.
 * - Restaurant's own courier: delivery is included in the restaurant share.
 * - Collection: no delivery.
 * - Delivery is excluded from fee calculations. Never deduct Uber delivery
 *   cost from restaurant settlement.
 * - No restaurant wallet. Refunds/chargebacks after settlement use Paystack
 *   reversal where possible, otherwise clawback, invoice or settlement hold.
 * - No cash on delivery. No card on delivery at launch.
 * - Munch Credits are a payment method (tender), not a discount, and are
 *   combinable with card.
 * - In-restaurant channels have zero platform transaction fees. If MunchMap
 *   processes payment there, the restaurant bears the proportional Paystack
 *   processing (all-proportional with a zero MunchMap split achieves this).
 * - Pay-at-till (payment_collected_by = restaurant_counter): no Paystack
 *   payment, no split, no fee ledger; method is till_cash/till_card/
 *   till_wallet/till_other. Order still recorded for KDS/history/reporting.
 */

import { assertIntegerCents, assertNonNegativeCents, formatZar } from "./money.js";
import type { ComputeFeesResult } from "./engine.js";
import type {
  DeliveryMode,
  PaymentCollectedBy,
  TillMethod,
} from "./types.js";

/** Bearer type used on Paystack split payloads. */
export const PAYSTACK_BEARER_TYPE = "all-proportional" as const;

export class SettlementError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export interface SettlementInput {
  fees: ComputeFeesResult;
  deliveryMode: DeliveryMode;
  paymentCollectedBy: PaymentCollectedBy;
  /** Munch Credits tendered as PAYMENT (not discount). */
  creditsAppliedCents?: number;
  /** Required when paymentCollectedBy = restaurant_counter. */
  tillMethod?: TillMethod;
}

export interface PaystackSplitPlan {
  bearerType: typeof PAYSTACK_BEARER_TYPE;
  /** Rand-cents routed to the restaurant subaccount. */
  subaccountAmountCents: number;
  /** Rand-cents kept by the MunchMap main account. */
  mainAccountAmountCents: number;
  /** What the customer is charged via Paystack (total minus credits tender). */
  chargeCents: number;
}

export interface SettlementResult {
  /** Post-discount food subtotal + delivery (when restaurant courier). */
  restaurantReceivableCents: number;
  /** Charged platform fees + delivery (when Uber Direct). */
  munchmapReceivableCents: number;
  creditsAppliedCents: number;
  /** Amount the customer pays: receivables total minus credits tender. */
  customerPayableCents: number;
  /** null for pay-at-till orders and zero-charge orders. */
  paystackSplit: PaystackSplitPlan | null;
  paystackFeeRecordedCents: number | null;
  paystackFeeAllocation: {
    restaurantBearerCents: number;
    munchmapBearerCents: number;
  } | null;
  /** Pay-at-till method when payment_collected_by = restaurant_counter. */
  tillMethod: TillMethod | null;
  warnings: string[];
}

/**
 * Computes who is owed what for an order and how the Paystack charge is
 * split. Pure function: no network, no Paystack call. The caller records the
 * ACTUAL fee returned by Paystack afterwards via recordActualPaystackFee().
 */
export function computeSettlement(input: SettlementInput): SettlementResult {
  const { fees, deliveryMode, paymentCollectedBy } = input;
  const warnings: string[] = [];

  if (deliveryMode === "COLLECTION" && fees.totals.deliveryCents !== 0) {
    throw new SettlementError(
      "COLLECTION_WITH_DELIVERY",
      "a collection order cannot include a delivery amount",
    );
  }

  const creditsAppliedCents = assertNonNegativeCents(
    input.creditsAppliedCents ?? 0,
    "creditsAppliedCents",
  );

  // --- pay-at-till: no Paystack payment, no split, no fee ledger ---
  if (paymentCollectedBy === "RESTAURANT_COUNTER") {
    if (!input.tillMethod) {
      throw new SettlementError(
        "TILL_METHOD_REQUIRED",
        "pay-at-till orders require a till method (till_cash/till_card/till_wallet/till_other)",
      );
    }
    const receivable = fees.totals.foodSubtotalPostDiscountCents + fees.totals.deliveryCents;
    return {
      restaurantReceivableCents: receivable,
      munchmapReceivableCents: 0,
      creditsAppliedCents: 0,
      customerPayableCents: receivable,
      paystackSplit: null,
      paystackFeeRecordedCents: null,
      paystackFeeAllocation: null,
      tillMethod: input.tillMethod,
      warnings: [
        "pay-at-till order: no Paystack payment, no split, no fee ledger; order recorded for KDS/history/reporting only",
      ],
    };
  }

  // --- MunchMap-processed payment ---
  const restaurantReceivableCents =
    fees.totals.foodSubtotalPostDiscountCents +
    (deliveryMode === "RESTAURANT_COURIER" ? fees.totals.deliveryCents : 0);

  const munchmapReceivableCents =
    fees.totals.feesTotalCents +
    (deliveryMode === "UBER_DIRECT" ? fees.totals.deliveryCents : 0);

  const receivablesTotalCents = restaurantReceivableCents + munchmapReceivableCents;
  if (creditsAppliedCents > receivablesTotalCents) {
    throw new SettlementError(
      "CREDITS_EXCEED_PAYABLE",
      `credits ${formatZar(creditsAppliedCents)} exceed the order total ${formatZar(receivablesTotalCents)}`,
    );
  }

  const customerPayableCents = receivablesTotalCents - creditsAppliedCents;

  let paystackSplit: PaystackSplitPlan | null = null;
  if (customerPayableCents > 0) {
    // The restaurant subaccount is paid its full receivable from the Paystack
    // charge. The main account keeps the remainder. When credits consumed the
    // whole MunchMap share (or more), the main account share goes to zero and
    // the shortfall is MunchMap's liability, settled off-platform per
    // transaction in payment_breakdowns (there is no restaurant wallet).
    const subaccountAmountCents = Math.min(restaurantReceivableCents, customerPayableCents);
    const mainAccountAmountCents = customerPayableCents - subaccountAmountCents;
    const shortfallCents = restaurantReceivableCents - subaccountAmountCents;
    if (shortfallCents > 0) {
      warnings.push(
        `credits tender exceeded MunchMap share: MunchMap owes the restaurant ${formatZar(
          shortfallCents,
        )} outside Paystack (record in payment_breakdowns; no wallet)`,
      );
    }
    if (mainAccountAmountCents < 0) {
      // Unreachable given Math.min above, kept as a guard.
      throw new SettlementError(
        "PAYSTACK_SPLIT_NEGATIVE",
        "computed negative Paystack main-account share",
      );
    }
    paystackSplit = {
      bearerType: PAYSTACK_BEARER_TYPE,
      subaccountAmountCents,
      mainAccountAmountCents,
      chargeCents: customerPayableCents,
    };
    if (mainAccountAmountCents === 0) {
      warnings.push(
        "Paystack main-account share is zero: with bearer_type all-proportional the restaurant subaccount bears 100% of the processing fee",
      );
    }
  } else if (customerPayableCents === 0 && creditsAppliedCents === receivablesTotalCents) {
    warnings.push(
      "fully credits-paid order: no Paystack charge; restaurant settlement is MunchMap's liability, record in payment_breakdowns",
    );
  }

  return {
    restaurantReceivableCents,
    munchmapReceivableCents,
    creditsAppliedCents,
    customerPayableCents,
    paystackSplit,
    paystackFeeRecordedCents: null,
    paystackFeeAllocation: null,
    tillMethod: null,
    warnings,
  };
}

/**
 * Allocates the ACTUAL fee Paystack returned for a charge across the parties
 * using the all-proportional rule, based on the split that was sent. Returns
 * what to persist on payments.paystack_fee_cents and the per-party bearing.
 */
export function recordActualPaystackFee(
  split: PaystackSplitPlan,
  actualFeeCents: number,
): { paystackFeeRecordedCents: number; paystackFeeAllocation: { restaurantBearerCents: number; munchmapBearerCents: number } } {
  assertNonNegativeCents(actualFeeCents, "actualFeeCents");
  if (split.chargeCents <= 0) {
    throw new SettlementError("NO_CHARGE", "cannot allocate a fee on a zero-value charge");
  }

  // all-proportional: each account bears the fee in proportion to its share
  // of the charge, floored to integer cents; the leftover cent (at most one
  // for a two-party split) goes to whichever account holds the larger share
  // (ties -> the main account).
  let restaurantBearerCents = Math.min(
    Math.floor((actualFeeCents * split.subaccountAmountCents) / split.chargeCents),
    actualFeeCents,
  );
  const mainFloorCents = Math.min(
    Math.floor((actualFeeCents * split.mainAccountAmountCents) / split.chargeCents),
    actualFeeCents,
  );
  const remainder = actualFeeCents - restaurantBearerCents - mainFloorCents;
  if (remainder > 0) {
    const largerIsRestaurant = split.subaccountAmountCents > split.mainAccountAmountCents;
    if (largerIsRestaurant) {
      restaurantBearerCents += remainder;
    }
  }
  const munchmapBearerCents = actualFeeCents - restaurantBearerCents;
  return {
    paystackFeeRecordedCents: actualFeeCents,
    paystackFeeAllocation: {
      restaurantBearerCents,
      munchmapBearerCents,
    },
  };
}

/** Builds the Paystack split payload array for a charge. */
export function buildPaystackSplits(
  split: PaystackSplitPlan,
  restaurantSubaccountCode: string,
): Array<{ subaccount: string; amount: number }> {
  assertIntegerCents(split.subaccountAmountCents, "subaccountAmountCents");
  if (!restaurantSubaccountCode) {
    throw new SettlementError("MISSING_SUBACCOUNT", "restaurant paystack_subaccount_code is required");
  }
  if (split.subaccountAmountCents <= 0) {
    return [];
  }
  return [
    {
      subaccount: restaurantSubaccountCode,
      amount: split.subaccountAmountCents,
    },
  ];
}
