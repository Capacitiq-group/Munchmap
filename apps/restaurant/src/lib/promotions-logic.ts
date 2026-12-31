/**
 * Promotions honesty logic (iteration 6). Pure functions — unit-tested in
 * src/lib/__tests__/promotions-logic.test.ts.
 *
 * HONESTY CONTRACT (iteration-6 §8):
 *  - Vouchers are PLATFORM instruments (MunchMap-issued); the restaurant app
 *    does NOT create vouchers. What restaurants create here are
 *    restaurant-funded promotions scoped to their own restaurant only.
 *  - Discount types are "Percent off" (percentage) and "Fixed off" (fixed)
 *    ONLY — item-level promotions (BOGO / free item) are not supported yet.
 *  - per_customer_limit is RECORDED ONLY in this release — backend
 *    enforcement for promotions is deferred (it is enforced for platform
 *    vouchers). The UI must never pretend it enforces.
 */

export const PROMOTION_TYPE_LABELS: Record<"percentage" | "fixed", string> = {
  percentage: "Percent off",
  fixed: "Fixed off",
};

export const ITEM_LEVEL_PROMO_NOTE =
  "Item-level promotions (BOGO / free item) are coming later.";

export const VOUCHER_INSTRUMENT_NOTE =
  "Vouchers are MunchMap platform instruments — this app never creates them. The promotions here are funded by you and apply to your restaurant only.";

export const PER_CUSTOMER_LIMIT_NOTE =
  "Recorded only — enforced for vouchers in this release";

export const PROMOTION_STATUSES = ["active", "paused", "ended"] as const;
export type PromotionStatus = (typeof PROMOTION_STATUSES)[number];

export interface PromotionInput {
  name?: string;
  code?: string;
  discountType?: string;
  /** Percent off, 0–100 (converted to basis points for storage). */
  percent?: number | string;
  /** Fixed-off amount in rands (converted to integer cents). */
  fixedRands?: number | string;
  minFoodSubtotalRands?: number | string;
  maxDiscountRands?: number | string;
  usageLimit?: number | string;
  perCustomerLimit?: number | string;
  status?: string;
}

export interface PromotionPayload {
  name: string;
  code: string;
  discount_type: "percentage" | "fixed";
  percentage_bps: number;
  fixed_amount_cents: number;
  max_discount_amount_cents: number;
  min_food_subtotal_cents: number;
  usage_limit: number;
  per_customer_limit: number;
  status: PromotionStatus;
}

export type PromotionBuild =
  | { ok: true; payload: PromotionPayload }
  | { ok: false; error: string };

function randsToCents(value: unknown): number {
  const rands = Number(value);
  if (!Number.isFinite(rands) || rands < 0) return -1;
  return Math.round(rands * 100);
}

function wholeNumber(value: unknown, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.floor(n);
}

/**
 * Builds the create/update payload for the promotions collection. Only the
 * two supported types exist — anything else is rejected rather than silently
 * coerced, so the UI can never imply item-level promotions work.
 */
export function buildPromotionPayload(input: PromotionInput): PromotionBuild {
  const name = String(input.name ?? "").trim();
  if (name.length < 2 || name.length > 120) {
    return { ok: false, error: "Give the promotion a name (2–120 characters)." };
  }
  const code = String(input.code ?? "").trim().toUpperCase();
  if (!/^[A-Z0-9]{4,32}$/.test(code)) {
    return { ok: false, error: "Codes are 4–32 uppercase letters or digits." };
  }
  const discountType = String(input.discountType ?? "");
  if (discountType !== "percentage" && discountType !== "fixed") {
    return { ok: false, error: "Only Percent off and Fixed off are supported right now." };
  }

  let percentageBps = 0;
  let fixedCents = 0;
  let maxDiscountCents = 0;
  if (discountType === "percentage") {
    const percent = Number(input.percent);
    if (!Number.isFinite(percent) || percent <= 0 || percent > 100) {
      return { ok: false, error: "Percent off must be between 1 and 100." };
    }
    percentageBps = Math.round(percent * 100);
  } else {
    fixedCents = randsToCents(input.fixedRands);
    if (fixedCents <= 0) {
      return { ok: false, error: "Enter the fixed discount amount in rands." };
    }
    maxDiscountCents = input.maxDiscountRands === undefined || input.maxDiscountRands === null || String(input.maxDiscountRands) === ""
      ? 0
      : randsToCents(input.maxDiscountRands);
    if (maxDiscountCents < 0) {
      return { ok: false, error: "The maximum discount must be 0 or more." };
    }
  }

  const minSubtotalCents =
    input.minFoodSubtotalRands === undefined || String(input.minFoodSubtotalRands ?? "") === ""
      ? 0
      : randsToCents(input.minFoodSubtotalRands);
  if (minSubtotalCents < 0) {
    return { ok: false, error: "The minimum food subtotal must be 0 or more." };
  }

  const status = String(input.status ?? "active");
  if (!(PROMOTION_STATUSES as readonly string[]).includes(status)) {
    return { ok: false, error: "Unknown promotion status." };
  }

  return {
    ok: true,
    payload: {
      name,
      code,
      discount_type: discountType,
      percentage_bps: percentageBps,
      fixed_amount_cents: fixedCents,
      max_discount_amount_cents: maxDiscountCents,
      min_food_subtotal_cents: minSubtotalCents,
      usage_limit: wholeNumber(input.usageLimit, 0),
      per_customer_limit: wholeNumber(input.perCustomerLimit, 0),
      status: status as PromotionStatus,
    },
  };
}

/** Basis points → "10%" style label (used by the list view). */
export function formatPercentFromBps(bps: number): string {
  const percent = bps / 100;
  return Number.isInteger(percent) ? `${percent}%` : `${percent.toFixed(1)}%`;
}
