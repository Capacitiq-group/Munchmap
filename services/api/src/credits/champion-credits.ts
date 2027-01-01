/**
 * Champion credit ledger (locked, iteration 2 decision 6).
 *
 * - Tiers: R20 / R30 / R40 (2000 / 3000 / 4000 cents), earned by group-order
 *   champions.
 * - Funded FROM the coordination fees collected on that order — issuance can
 *   never exceed the order's coordination fee total.
 * - Expire 30 days from issue.
 * - Reverse on order refund: NEGATIVE entry in champion_credit_ledger.
 * - Reverse the excess when fees fall below the issued credit (e.g. a later
 *   adjustment reduces coordination fees below the issued tier).
 */

import { PB_COLLECTIONS } from "@numo/types";
import type PocketBase from "pocketbase";

// Iteration-11 §4.1: tiers now come from marketConfig.champion.tiers.
// Kept as type-only export for backward compat.
export interface ChampionTier { min_minor: number; max_minor: number | null; credit_minor: number }
const DAY_MS = 24 * 60 * 60 * 1000;

export class ChampionCreditError extends Error {
  constructor(
    public readonly code: "credit_exceeds_fees" | "no_qualifying_fees",
    message?: string,
  ) {
    super(message ?? code);
  }
}

/**
 * Highest champion tier the order's coordination fees can fully cover.
 * Returns null when fees are below the lowest tier — in that case the
 * champion still receives the fees COLLECTED (cap-at-fees, pre-start #3):
 * see issueChampionCredit, which credits `fees` instead of issuing nothing.
 */
export function championTierForCoordinationFees(
  coordinationFeeTotalCents: number,
  tiers: Array<{ min_minor: number; max_minor: number | null; credit_minor: number }>,
): number | null {
  if (!Number.isInteger(coordinationFeeTotalCents) || coordinationFeeTotalCents < 0) {
    throw new Error("coordinationFeeTotalCents must be a non-negative integer");
  }
  let tier: number | null = null;
  for (const t of tiers) {
    if (coordinationFeeTotalCents >= t.min_minor && (t.max_minor === null || coordinationFeeTotalCents <= t.max_minor)) {
      tier = t.credit_minor;
    }
  }
  return tier;
}

export interface IssueChampionCreditInput {
  userId: string;
  orderId: string;
  coordinationFeeTotalCents: number;
}

/**
 * Issues the champion credit for a submitted group order (if the fees cover
 * a tier) and writes both ledger entries with a 30-day expiry.
 */
export async function issueChampionCredit(
  pb: PocketBase,
  input: IssueChampionCreditInput & { tiers: Array<{ min_minor: number; max_minor: number | null; credit_minor: number }>; expiryDays: number },
): Promise<{ issued: boolean; amountCents: number; entryId?: string; expiresAt?: string }> {
  const tier = championTierForCoordinationFees(input.coordinationFeeTotalCents, input.tiers);
  // CAP-AT-FEES (pre-start #3): below the lowest tier the champion still
  // receives the coordination fees collected on the order — never zero.
  const amount =
    tier === null
      ? Math.max(0, Math.floor(input.coordinationFeeTotalCents))
      : tier;
  if (amount === 0) {
    return { issued: false, amountCents: 0 };
  }
  if (amount > input.coordinationFeeTotalCents) {
    throw new ChampionCreditError("credit_exceeds_fees");
  }
  const expiresAt = new Date(Date.now() + input.expiryDays * DAY_MS).toISOString();
  const note =
    tier === null
      ? `champion credit capped at fees collected (${input.coordinationFeeTotalCents}c, below lowest tier)`
      : `champion credit tier R${tier / 100} funded from coordination fees (${input.coordinationFeeTotalCents}c)`;
  const entry = await pb.collection(PB_COLLECTIONS.championCreditLedger).create({
    user: input.userId,
    order: input.orderId,
    entry_type: "earned",
    amount_cents: amount,
    expires_at: expiresAt,
    note,
  });
  // Mirror into the spendable credits ledger.
  await pb.collection(PB_COLLECTIONS.creditsLedger).create({
    user: input.userId,
    source: "champion_credit",
    amount_cents: amount,
    order: input.orderId,
    expires_at: expiresAt,
    note: "champion credit (from coordination fees)",
  });
  return { issued: true, amountCents: amount, entryId: entry.id, expiresAt };
}

/**
 * Reverses champion credits when the order is refunded: NEGATIVE entry, and
 * a mirrored negative credits_ledger row so the spendable balance drops.
 * Pass `excessCents` to claw back an over-issued credit (fees fell below the
 * issued tier after an adjustment) — the reversal is capped at what was
 * issued for the order.
 */
export async function reverseChampionCredits(
  pb: PocketBase,
  input: { userId: string; orderId: string; amountCents?: number; excessCents?: number; reason: string },
): Promise<{ reversedCents: number }> {
  const issued = await pb
    .collection(PB_COLLECTIONS.championCreditLedger)
    .getFullList({
      filter: `order = "${input.orderId}" && user = "${input.userId}" && entry_type = "earned"`,
      requestKey: null,
    });
  const issuedTotal = issued.reduce((sum, r) => sum + Number(r.amount_cents ?? 0), 0);
  const alreadyReversed = await pb
    .collection(PB_COLLECTIONS.championCreditLedger)
    .getFullList({
      filter: `order = "${input.orderId}" && user = "${input.userId}" && entry_type = "reversed"`,
      requestKey: null,
    });
  const reversedTotal = alreadyReversed.reduce((sum, r) => sum + Math.abs(Number(r.amount_cents ?? 0)), 0);
  const stillIssued = issuedTotal - reversedTotal;

  const requested = input.excessCents ?? input.amountCents ?? stillIssued;
  const amount = Math.max(0, Math.min(Math.floor(requested), stillIssued));
  if (amount === 0) return { reversedCents: 0 };

  const expiresAt = new Date().toISOString();
  await pb.collection(PB_COLLECTIONS.championCreditLedger).create({
    user: input.userId,
    order: input.orderId,
    entry_type: "reversed",
    amount_cents: -amount,
    expires_at: expiresAt,
    note: input.reason.slice(0, 200),
  });
  await pb.collection(PB_COLLECTIONS.creditsLedger).create({
    user: input.userId,
    source: "refund_reversal",
    amount_cents: -amount,
    order: input.orderId,
    note: input.reason.slice(0, 200),
  });
  return { reversedCents: amount };
}
