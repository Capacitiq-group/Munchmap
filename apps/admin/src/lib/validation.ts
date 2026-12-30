/**
 * Pure admin helpers — shared with the vitest test. No PocketBase imports.
 */

// ------------------------------------------------------------ refund input

export interface RefundValidation {
  ok: boolean;
  /** Refund cents to send; undefined means "refund the full amount". */
  cents?: number;
  error?: string;
}

/**
 * Validates a refund amount entered in RANDS (e.g. "149.90" or "200").
 * Empty input means full refund of the order total. Amounts must be
 * positive and cannot exceed the order total.
 */
export function validateRefundAmountCents(raw: string | number | null | undefined, orderTotalCents: number): RefundValidation {
  if (raw === null || raw === undefined || raw === "") {
    return { ok: true };
  }
  const value = typeof raw === "number" ? raw : Number(String(raw).replace(/["\s]/g, ""));
  if (!Number.isFinite(value)) {
    return { ok: false, error: "Refund amount must be a number." };
  }
  const cents = Math.round(value * 100);
  if (cents <= 0) {
    return { ok: false, error: "Refund amount must be greater than zero." };
  }
  if (!Number.isInteger(orderTotalCents) || orderTotalCents <= 0) {
    return { ok: false, error: "Order has no payable total to refund against." };
  }
  if (cents > orderTotalCents) {
    return { ok: false, error: "Refund amount cannot exceed the order total." };
  }
  return { ok: true, cents };
}

// ------------------------------------------------- approval requirements

const REQUIREMENT_LABELS: Record<string, string> = {
  kyc_approved: "KYC identity verification approved (Didit)",
  documents_approved: "Documents approved (Certificate of Acceptability + premises)",
  payout_account_verified: "Payout account captured",
};

/**
 * Formats the requirements_unmet AdminError message (a comma-separated
 * requirement list) into human-readable rows the review screen can render.
 * Unknown requirement keys pass through as-is.
 */
export function formatUnmetRequirements(adminMessage: string): string[] {
  return adminMessage
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((key) => REQUIREMENT_LABELS[key] ?? key);
}

// ------------------------------------------------------------ fee report

export interface FeeReportTotals {
  lowOrderFeeCents: number;
  coordinationFeeCents: number;
  commissionCents: number;
  individualServiceFeeCents: number;
  ordersCount: number;
  from: string;
  to: string;
}

export interface FeeReportRow {
  label: string;
  cents: number;
  note?: string;
}

/**
 * Builds the fee-report rows. The commission and individual-service-fee
 * rows ALWAYS render zero with an explicit "(locked)" note — the report
 * exists to prove the fee engine never levies them.
 */
export function feeReportRows(report: FeeReportTotals): FeeReportRow[] {
  return [
    { label: "Low-order fees collected", cents: report.lowOrderFeeCents },
    { label: "Group-order coordination fees collected", cents: report.coordinationFeeCents },
    { label: "Restaurant commission", cents: 0, note: "R0.00 (locked)" },
    { label: "Individual service fee", cents: 0, note: "R0.00 (always zero)" },
  ];
}

export const FEE_REPORT_NOTE =
  "Fees are computed by packages/fees server-side. This report only aggregates the fee_ledger lines the engine wrote.";

export function isValidDateRange(from: string, to: string): boolean {
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  if (!datePattern.test(from) || !datePattern.test(to)) return false;
  const fromT = new Date(`${from}T00:00:00.000Z`).getTime();
  const toT = new Date(`${to}T23:59:59.999Z`).getTime();
  return Number.isFinite(fromT) && Number.isFinite(toT) && fromT <= toT;
}
