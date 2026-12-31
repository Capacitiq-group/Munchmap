/**
 * Reward cost control (locked, iteration 2 decision 2).
 *
 * Hard monthly credit-issuance budget as a configurable percentage of MRR
 * (default 5%). When the cap is hit, NEW issuances pause; existing credits
 * remain spendable and pending credits still vest. Monthly issuance is
 * tracked by summing positive credits_ledger issuance rows for the calendar
 * month (Africa/Johannesburg).
 *
 * Risk note (documented in BUILD_REPORT_2 + docs): one referrer at the 5-per-
 * month referral cap can consume ~63% of a R399 Starter subscription
 * (5 × R25 = R125 = 31%… plus their own R25 = R150 ≈ 38%; with welcome credits
 * in the mix the exposure is higher — see docs/pricing-fees.md addendum).
 */

import { PB_COLLECTIONS } from "@munchmap/types";
import type PocketBase from "pocketbase";

export const DEFAULT_CREDIT_BUDGET_PERCENT_OF_MRR = 0.05; // 5%

export interface CreditBudgetConfig {
  /** Fraction of MRR (0.05 = 5%). */
  percentOfMrr: number;
  /** Hard floor so a zero-MRR launch month still has a small budget (cents). */
  floorCents: number;
}

export const DEFAULT_CREDIT_BUDGET: CreditBudgetConfig = {
  percentOfMrr: DEFAULT_CREDIT_BUDGET_PERCENT_OF_MRR,
  floorCents: 20000, // R200 minimum monthly budget
};

/** Calendar month key in Africa/Johannesburg (UTC+2, no DST). */
export function monthKeyFor(date: Date = new Date()): string {
  const jhb = new Date(date.getTime() + 2 * 60 * 60 * 1000);
  return `${jhb.getUTCFullYear()}-${String(jhb.getUTCMonth() + 1).padStart(2, "0")}`;
}

const ISSUANCE_SOURCES = ["welcome_credit", "referral", "champion_credit"] as const;

/**
 * Sums positive issuance rows for the month from credits_ledger.
 * (Spend/reversal/expiry rows are negative or different sources and are not
 * counted against the budget.)
 */
export async function monthlyIssuedCreditsCents(pb: PocketBase, monthKey: string): Promise<number> {
  const entries = await pb
    .collection(PB_COLLECTIONS.creditsLedger)
    .getFullList({
      filter: ISSUANCE_SOURCES.map((s) => `source = "${s}"`).join(" || "),
      requestKey: null,
    });
  let sum = 0;
  for (const e of entries) {
    const created = new Date(String(e.created ?? e.created_at ?? "")).getTime();
    if (!Number.isFinite(created)) continue;
    if (monthKeyFor(new Date(created)) !== monthKey) continue;
    const amount = Number(e.amount_cents ?? 0);
    if (amount > 0) sum += amount;
  }
  return sum;
}

/**
 * MRR from active org subscriptions (trial counts at plan price; expired/
 * cancelled do not).
 */
export async function monthlyRecurringRevenueCents(pb: PocketBase): Promise<number> {
  const subs = await pb
    .collection(PB_COLLECTIONS.subscriptions)
    .getFullList({ filter: `status = "active" || status = "trial"`, requestKey: null });
  return subs.reduce((sum, s) => sum + Number(s.price_cents ?? 0), 0);
}

export interface BudgetStatus {
  monthKey: string;
  capCents: number;
  issuedCents: number;
  remainingCents: number;
  paused: boolean;
  mrrCents: number;
}

export async function getCreditBudgetStatus(
  pb: PocketBase,
  config: CreditBudgetConfig = DEFAULT_CREDIT_BUDGET,
  now: Date = new Date(),
): Promise<BudgetStatus> {
  const monthKey = monthKeyFor(now);
  const mrrCents = await monthlyRecurringRevenueCents(pb);
  const capCents = Math.max(config.floorCents, Math.floor(mrrCents * config.percentOfMrr));
  const issuedCents = await monthlyIssuedCreditsCents(pb, monthKey);
  return {
    monthKey,
    capCents,
    issuedCents,
    remainingCents: Math.max(0, capCents - issuedCents),
    paused: issuedCents >= capCents,
    mrrCents,
  };
}

// §7: single-instance write lock so the budget check-and-issue sequence is
// atomic WITHIN a services/api instance (the pilot topology). Multi-instance
// deployments need a transactional counter or row lock — still a launch gate.
let budgetLock: Promise<void> = Promise.resolve();

/** Serialises async work so concurrent issuances cannot overshoot the cap. */
export async function withBudgetLock<T>(work: () => Promise<T>): Promise<T> {
  const previous = budgetLock;
  let release!: () => void;
  budgetLock = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous.catch(() => undefined);
  try {
    return await work();
  } finally {
    release();
  }
}

export class CreditBudgetPausedError extends Error {
  constructor(public readonly status: BudgetStatus) {
    super(`monthly credit budget exhausted (${status.issuedCents}/${status.capCents} cents)`);
  }
}

/**
 * Budget gate for NEW issuances. Throws CreditBudgetPausedError when the cap
 * is hit — existing credits stay spendable; pending credits still vest.
 */
export async function assertCreditBudgetAvailable(
  pb: PocketBase,
  requestedCents: number,
  config: CreditBudgetConfig = DEFAULT_CREDIT_BUDGET,
): Promise<BudgetStatus> {
  const status = await getCreditBudgetStatus(pb, config);
  if (status.paused || status.remainingCents < requestedCents) {
    throw new CreditBudgetPausedError(status);
  }
  return status;
}
