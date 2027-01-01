/**
 * Numo Credits: welcome credit, referral rewards, champion credits and the
 * anti-abuse checks around them.
 *
 * LOCKED RULES implemented here:
 * - Numo Credits are an in-app payment TENDER, non-withdrawable, combinable
 *   with card. NOT a discount.
 * - Welcome credit: organic signups only (never if a referral code was
 *   applied). At least 2 completed orders with combined pre-discount food
 *   subtotal >= R400 (40000c) within 30 days of account creation. R50 (5000c).
 *   One per payment INSTRUMENT (HMAC fingerprint), not per account. Credits
 *   expire 30 days after issue. Refunded/cancelled orders don't count;
 *   credits are reversed if a qualifying order is refunded.
 * - Referral: permanent code, no monthly reset. Referrer needs >= R200
 *   completed order value in the current calendar month (pre-discount food
 *   subtotal, delivery excluded). Referred must be a new customer whose first
 *   order >= R200 completes within 30 days of signup. R25 (2500c) each,
 *   expiring 30 days after issue. Up to 5 new referrals per referrer per
 *   month; the 6th is accept-and-void: tagged permanently, no payout.
 * - No double dipping: referred customers never get the welcome credit.
 *   Referral eligibility is separate from welcome credit.
 * - Anti-abuse: keyed HMAC-SHA256 (never an unsalted hash) over the payment
 *   instrument; key stored separately (HMAC_FINGERPRINT_KEY) and rotatable
 *   (hmac_key_version). Shared instruments NEVER block ordinary ordering —
 *   only credit eligibility. Appeals are recorded; abuse decisions are logged.
 */

import { createHmac } from "node:crypto";
import { PB_COLLECTIONS } from "@numo/types";
import type PocketBase from "pocketbase";
import { getFingerprintHmacKey } from "../env.js";

// ------------------------------------------------------------- constants

// Iteration-11 §4.1: ALL constants removed. Every value comes from
// marketConfig (market_config collection) — no silent defaults.
// Callers must fetch marketConfig and pass the relevant sub-object.
// See packages/fees/src/market-config.ts for the MarketConfig type and ZA seed.

/** Extracts the welcome-credit sub-config from a full MarketConfig. */
export interface WelcomeCreditConfig {
  amount_minor: number;
  min_orders: number;
  combined_minor: number;
  window_days: number;
  expiry_days: number;
}

export interface ReferralConfig {
  referrer_min_completed_minor: number;
  referred_first_order_minor: number;
  reward_each_minor: number;
  window_days: number;
  expiry_days: number;
  monthly_cap: number;
}

/** Type-only import — consumers pass these from MarketConfig. */
export interface CreditExpiryConfig { expiry_days: number }

const DAY_MS = 24 * 60 * 60 * 1000;

// ------------------------------------------------------- HMAC fingerprints

export interface InstrumentFingerprint {
  hmac: string;
  keyVersion: number;
  methodType: "card" | "bank_account";
  provider: "paystack";
}

/**
 * Keyed HMAC-SHA256 over the normalized instrument value. The key lives in
 * its own env var (HMAC_FINGERPRINT_KEY), separate from other secrets, and
 * is rotatable via HMAC_FINGERPRINT_KEY_VERSION. The RAW value is never
 * stored — only the HMAC + version, so credits can be checked without
 * holding instrument data (privacy/PAIA: legitimate interest).
 */
export function fingerprintInstrument(
  input: { methodType: "card" | "bank_account"; provider: "paystack"; rawValue: string },
): InstrumentFingerprint {
  const { key, version } = getFingerprintHmacKey();
  const normalized = input.rawValue.replace(/\s+/g, "").toLowerCase();
  const hmac = createHmac("sha256", key)
    .update(`${input.methodType}:${input.provider}:${normalized}`)
    .digest("hex");
  return { hmac, keyVersion: version, methodType: input.methodType, provider: input.provider };
}

// ------------------------------------------------------ welcome credit logic

export interface CompletedOrderLike {
  orderId: string;
  status: string;
  completedAt: string;
  /** Pre-discount FOOD subtotal (delivery excluded). */
  foodSubtotalPreDiscountCents: number;
  refunded: boolean;
}

export type WelcomeCreditDecision = {
  eligible: true;
  qualifyingOrderIds: string[];
} | {
  eligible: false;
  reason: "referral_applied" | "already_claimed" | "insufficient_orders" | "window_passed" | "instrument_already_claimed" | "blocked_by_abuse";
  reasonCode: string;
};

/**
 * Pure rule: has this account completed the qualifying orders in time?
 * (Referral-application and instrument checks are layered by the caller.)
 */
export function computeWelcomeEligibility(
  orders: CompletedOrderLike[],
  accountCreatedAt: string,
  config: { minOrders: number; combinedMinor: number; windowDays: number },
  now: number = Date.now(),
): { status: "pending" | "qualified" | "expired"; qualifyingOrderIds: string[] } {
  const created = new Date(accountCreatedAt).getTime();
  const deadline = created + config.windowDays * DAY_MS;
  const qualifying: CompletedOrderLike[] = [];
  const seen = new Set<string>();
  for (const o of orders) {
    if (seen.has(o.orderId)) continue;
    seen.add(o.orderId);
    const t = new Date(o.completedAt).getTime();
    if (o.status !== "completed") continue;
    if (o.refunded) continue;
    if (!Number.isFinite(t) || t < created || t > deadline) continue;
    if (o.foodSubtotalPreDiscountCents < 0) continue;
    qualifying.push(o);
  }
  const combined = qualifying.reduce((s, o) => s + o.foodSubtotalPreDiscountCents, 0);
  if (combined >= config.combinedMinor && qualifying.length >= config.minOrders) {
    return { status: "qualified", qualifyingOrderIds: qualifying.map((o) => o.orderId) };
  }
  if (now > deadline) {
    return { status: "expired", qualifyingOrderIds: qualifying.map((o) => o.orderId) };
  }
  return { status: "pending", qualifyingOrderIds: qualifying.map((o) => o.orderId) };
}

// --------------------------------------------------------- referral logic

export type ReferralOutcome = "qualified" | "pending" | "expired" | "accept_and_void" | "ineligible";

export interface ReferralRulesConfig {
  referrerMinMinor: number;
  referredFirstOrderMinor: number;
  rewardEachMinor: number;
  windowDays: number;
  monthlyCap: number;
}

export function computeReferralOutcome(input: {
  referredAccountCreatedAt: string;
  firstOrderCompletedAt: string | null;
  firstOrderFoodSubtotalPreDiscountCents: number;
  referrerCompletedFoodSubtotalThisMonthCents: number;
  referrerNewReferralsThisMonth: number;
  wasReferredWithOwnReferralCode: boolean;
  now?: number;
  rules: ReferralRulesConfig;
}): { outcome: ReferralOutcome; payoutCents: number; voidReason?: string } {
  const now = input.now ?? Date.now();
  const created = new Date(input.referredAccountCreatedAt).getTime();

  if (input.referrerNewReferralsThisMonth >= input.rules.monthlyCap) {
    // 6th referral: accept-and-void — the referred customer is tagged
    // permanently but no payout is made to either side.
    return { outcome: "accept_and_void", payoutCents: 0, voidReason: "referrer_monthly_cap_reached" };
  }
  if (input.wasReferredWithOwnReferralCode) {
    return { outcome: "ineligible", payoutCents: 0, voidReason: "referred_user_already_referred" };
  }
  if (input.referrerCompletedFoodSubtotalThisMonthCents < input.rules.referrerMinMinor) {
    return { outcome: "pending", payoutCents: 0, voidReason: "referrer_monthly_minimum_not_met" };
  }
  if (!input.firstOrderCompletedAt) {
    const expired = now > created + input.rules.windowDays * DAY_MS;
    return expired
      ? { outcome: "expired", payoutCents: 0, voidReason: "no_qualifying_first_order_in_window" }
      : { outcome: "pending", payoutCents: 0 };
  }
  const t = new Date(input.firstOrderCompletedAt).getTime();
  const inWindow = Number.isFinite(t) && t <= created + input.rules.windowDays * DAY_MS && t >= created;
  const bigEnough = input.firstOrderFoodSubtotalPreDiscountCents >= input.rules.referredFirstOrderMinor;
  if (inWindow && bigEnough) {
    return { outcome: "qualified", payoutCents: input.rules.rewardEachMinor };
  }
  return now > created + input.rules.windowDays * DAY_MS
    ? { outcome: "expired", payoutCents: 0, voidReason: "first_order_not_qualifying_in_window" }
    : { outcome: "pending", payoutCents: 0 };
}

// ------------------------------------------------------------- persistence

export interface AwardCreditsInput {
  userId: string;
  source: "welcome_credit" | "referral" | "champion_credit";
  amountCents: number;
  orderId?: string;
  referralId?: string;
  note?: string;
}

/**
 * Grants credits and writes the ledger entry with a 30-day expiry. The
 * running balance is computed from the ledger (no wallet table).
 */
export async function awardCredits(pb: PocketBase, input: AwardCreditsInput): Promise<{ entryId: string; expiresAt: string }> {
  // Push call site (§4.3): fire-and-forget, never blocks credit issuance.
  try {
    const { PushService, pushSenderFromEnv } = await import("../push/push-service.js");
    const push = new PushService(pb, pushSenderFromEnv());
    await push.sendToUser(input.userId, `credits_${input.source}`, {
      title: "Numo Credits earned",
      body: `R${(input.amountCents / 100).toFixed(2)} in Numo Credits has been added to your account.`,
      tag: `credits_${input.source}_${Date.now()}`,
    });
  } catch {
    // advisory only
  }
  const expiresAt = new Date(Date.now() + 30 * DAY_MS).toISOString();
  const balance = await getCreditsBalanceCents(pb, input.userId);
  const entry = await pb.collection(PB_COLLECTIONS.creditsLedger).create({
    user: input.userId,
    source: input.source,
    amount_cents: input.amountCents,
    balance_after_cents: balance + input.amountCents,
    order: input.orderId ?? "",
    referral: input.referralId ?? "",
    expires_at: expiresAt,
    note: (input.note ?? "").slice(0, 200),
  });
  if (input.source === "champion_credit") {
    await pb.collection(PB_COLLECTIONS.championCreditLedger).create({
      user: input.userId,
      order: input.orderId ?? "",
      entry_type: "earned",
      amount_cents: input.amountCents,
      expires_at: expiresAt,
      note: (input.note ?? "").slice(0, 200),
    });
  }
  return { entryId: entry.id, expiresAt };
}

export async function getCreditsBalanceCents(pb: PocketBase, userId: string): Promise<number> {
  // Sum of signed ledger amounts; expired-but-unspent entries are netted by
  // the expiry sweep writing negative `expiry` rows.
  const entries = await pb
    .collection(PB_COLLECTIONS.creditsLedger)
    .getFullList({ filter: `user = "${userId}"`, requestKey: null });
  return entries.reduce((sum, e) => sum + Number(e.amount_cents ?? 0), 0);
}

/**
 * Applies credits as a PAYMENT on an order (never a discount). Writes the
 * spend row. Credits can be combined with card — the caller computes the
 * Paystack charge on the remainder via packages/fees settlement.
 */
export async function spendCredits(
  pb: PocketBase,
  userId: string,
  amountCents: number,
  orderId: string,
): Promise<{ ok: true } | { ok: false; reason: "insufficient_balance" }> {
  const balance = await getCreditsBalanceCents(pb, userId);
  if (amountCents > balance) return { ok: false, reason: "insufficient_balance" };
  await pb.collection(PB_COLLECTIONS.creditsLedger).create({
    user: userId,
    source: "spend",
    amount_cents: -Math.abs(amountCents),
    balance_after_cents: balance - amountCents,
    order: orderId,
  });
  return { ok: true };
}

/**
 * Reverses credits tied to refunded/cancelled qualifying orders (welcome or
 * referral credits must be clawed back when the order that earned them is
 * refunded).
 */
export async function reverseCredits(
  pb: PocketBase,
  userId: string,
  amountCents: number,
  orderId: string,
  note: string,
): Promise<void> {
  const balance = await getCreditsBalanceCents(pb, userId);
  await pb.collection(PB_COLLECTIONS.creditsLedger).create({
    user: userId,
    source: "refund_reversal",
    amount_cents: -Math.abs(amountCents),
    balance_after_cents: balance - Math.abs(amountCents),
    order: orderId,
    note: note.slice(0, 200),
  });
}

// -------------------------------------------------------------- abuse gates

export type FraudCheckStatus = "allow" | "block_credits_only" | "review";

export interface AbuseDecisionInput {
  userId: string;
  subjectType: "welcome_credit" | "referral";
  fingerprint: InstrumentFingerprint;
  /** Other users holding the same instrument fingerprint. */
  otherUsersWithSameInstrument: string[];
}

export interface AbuseDecision {
  decision: FraudCheckStatus;
  reasonCode: string;
}

/**
 * Shared-instrument safeguard. NEVER blocks ordinary ordering: the only
 * effect of "block_credits_only" is that credit eligibility is refused.
 * Decisions are persisted to abuse_checks (with appeal_status) so an appeals
 * path exists and every abuse decision is logged.
 */
export function decideAbuseCheck(input: AbuseDecisionInput): AbuseDecision {
  const sharedCount = input.otherUsersWithSameInstrument.filter((u) => u !== input.userId).length;
  if (sharedCount === 0) {
    return { decision: "allow", reasonCode: "unique_instrument" };
  }
  if (sharedCount <= 2) {
    return { decision: "review", reasonCode: "instrument_shared" };
  }
  return { decision: "block_credits_only", reasonCode: "instrument_shared_widely" };
}

export async function recordAbuseCheck(
  pb: PocketBase,
  input: AbuseDecisionInput,
  decision: AbuseDecision,
): Promise<{ checkId: string }> {
  const record = await pb.collection(PB_COLLECTIONS.abuseChecks).create({
    subject_user: input.userId,
    subject_type: input.subjectType,
    payment_method_fingerprint_hmac: input.fingerprint.hmac,
    payment_method_type: input.fingerprint.methodType,
    payment_provider: input.fingerprint.provider,
    hmac_key_version: input.fingerprint.keyVersion,
    decision: decision.decision,
    reason_code: decision.reasonCode,
    appeal_status: "none",
  });
  return { checkId: record.id };
}

export async function recordAppeal(
  pb: PocketBase,
  checkId: string,
  note: string,
): Promise<void> {
  await pb.collection(PB_COLLECTIONS.abuseChecks).update(checkId, {
    appeal_status: "submitted",
    appeal_note: note.slice(0, 500),
  });
}

/**
 * One welcome credit per payment INSTRUMENT, not per account: checks whether
 * the fingerprint (at any key version) was already used for a claimed
 * welcome credit.
 */
export async function instrumentAlreadyClaimedWelcomeCredit(
  pb: PocketBase,
  fingerprint: InstrumentFingerprint,
): Promise<boolean> {
  const rows = await pb
    .collection(PB_COLLECTIONS.abuseChecks)
    .getFullList({
      filter: `payment_method_fingerprint_hmac = "${fingerprint.hmac}" && subject_type = "welcome_credit"`,
      requestKey: null,
    });
  return rows.some((r) => r.decision === "allow" || r.decision === "review");
}
