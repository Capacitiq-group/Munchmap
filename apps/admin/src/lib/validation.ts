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

// ------------------------------------------------------ refund queue rows

export const REFUND_MECHANISM_LABELS: Record<string, string> = {
  paystack_refund: "Paystack refund",
  paystack_reversal: "Paystack reversal",
  clawback: "Clawback",
  invoice: "Invoice",
  settlement_hold: "Settlement hold",
};

export const REFUND_STATUS_LABELS: Record<string, string> = {
  pending: "Pending",
  processed: "Processed",
  failed: "Failed",
  reversed: "Reversed",
};

export interface RefundRowActions {
  canApprove: boolean;
  canReject: boolean;
  hint: string;
}

/**
 * Refund decision formatter: (mechanism, status) → which queue actions are
 * available. Only `pending` rows can be approved or rejected; terminal
 * statuses (processed | failed | reversed) are read-only.
 */
export function refundDecision(mechanism: string, status: string): RefundRowActions {
  void mechanism;
  if (status === "pending") {
    return {
      canApprove: true,
      canReject: true,
      hint: "Approve runs the refund (Paystack / admin-service path); reject marks it failed with your note.",
    };
  }
  return {
    canApprove: false,
    canReject: false,
    hint: `Terminal status (${REFUND_STATUS_LABELS[status] ?? status}) — no further actions.`,
  };
}

export function humanizeRefundMechanism(mechanism: string): string {
  const known = REFUND_MECHANISM_LABELS[mechanism];
  if (known) return known;
  return mechanism ? mechanism.replace(/_/g, " ") : "—";
}

export function humanizeRefundStatus(status: string): string {
  return REFUND_STATUS_LABELS[status] ?? status;
}

// ------------------------------------------------- content report reasons

export const REPORT_REASON_LABELS: Record<string, string> = {
  misleading_image: "Misleading image",
  ai_misrepresentation: "AI misrepresentation",
  inappropriate_content: "Inappropriate content",
  copyright: "Copyright",
  wrong_info: "Wrong info",
  other: "Other",
};

/** Humanized reason codes; unknown keys fall back to underscore humanizing. */
export function humanizeReportReason(reason: string): string {
  const known = REPORT_REASON_LABELS[reason];
  if (known) return known;
  return reason.replace(/_/g, " ").trim() || "Other";
}

// ----------------------------------------------------- credit budget bar

export interface CreditBudgetStatusLike {
  monthKey: string;
  capCents: number;
  issuedCents: number;
  remainingCents: number;
  paused: boolean;
  mrrCents: number;
}

export interface BudgetDashboardView {
  monthKey: string;
  capCents: number;
  issuedCents: number;
  remainingCents: number;
  mrrCents: number;
  paused: boolean;
  /** Precise percent (1 decimal) for the label. */
  percentUsed: number;
  /** Clamped integer percent for the progress-bar width. */
  barPercent: number;
  warning: string | null;
}

/**
 * Budget dashboard math from a getCreditBudgetStatus-like input. The bar
 * clamps at 100% when over cap; a zero cap with issuance counts as fully
 * used (matches getCreditBudgetStatus's `issued >= cap` paused rule).
 */
export function budgetDashboardView(status: CreditBudgetStatusLike): BudgetDashboardView {
  const capCents = Math.max(0, Math.round(Number(status.capCents) || 0));
  const issuedCents = Math.max(0, Math.round(Number(status.issuedCents) || 0));
  const raw = capCents > 0 ? (issuedCents / capCents) * 100 : issuedCents > 0 ? 100 : 0;
  const percentUsed = Math.round(raw * 10) / 10;
  const barPercent = Math.max(0, Math.min(100, Math.round(raw)));
  const remainingCents = Math.max(0, capCents - issuedCents);
  const warning =
    Boolean(status.paused) || issuedCents >= capCents
      ? "Monthly credit budget exhausted — new issuances are paused until the next month."
      : raw >= 90
        ? "Approaching the monthly credit cap."
        : null;
  return {
    monthKey: String(status.monthKey ?? ""),
    capCents,
    issuedCents,
    remainingCents,
    mrrCents: Math.max(0, Math.round(Number(status.mrrCents) || 0)),
    paused: Boolean(status.paused) || issuedCents >= capCents,
    percentUsed,
    barPercent,
    warning,
  };
}

// ------------------------------------------ fee identifier breakdown rows

export const FEE_IDENTIFIER_LABELS: Record<string, string> = {
  GROUP_ORDER_COORDINATION_FEE: "Group-order coordination fee",
  LOW_ORDER_FEE: "Low-order fee",
  RESTAURANT_COMMISSION: "Restaurant commission",
  INDIVIDUAL_SERVICE_FEE: "Individual service fee",
};

export function humanizeFeeIdentifier(identifier: string): string {
  const known = FEE_IDENTIFIER_LABELS[identifier];
  if (known) return known;
  return identifier ? identifier.replace(/_/g, " ").toLowerCase() : "—";
}

export interface FeeIdentifierLine {
  identifier: string;
  count: number;
  totalCents: number;
}

export interface FeeChannelLine {
  channel: string;
  orders: number;
  totalCents: number;
}

/** Per-identifier breakdown rows (actual fee_ledger sums — the PROOF rows). */
export function feeBreakdownRows(lines: FeeIdentifierLine[]): FeeReportRow[] {
  return lines.map((line) => ({
    label: humanizeFeeIdentifier(line.identifier),
    cents: line.totalCents,
    note: `${line.count} fee ${line.count === 1 ? "line" : "lines"}`,
  }));
}

export const FEE_REPORT_NOTE =
  "Fees are computed by packages/fees server-side. This report only aggregates the fee_ledger lines the engine wrote.";

export function humanizeChannel(channel: string): string {
  return channel ? channel.toLowerCase().replace(/_/g, " ") : "—";
}

export function isValidDateRange(from: string, to: string): boolean {
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  if (!datePattern.test(from) || !datePattern.test(to)) return false;
  const fromT = new Date(`${from}T00:00:00.000Z`).getTime();
  const toT = new Date(`${to}T23:59:59.999Z`).getTime();
  return Number.isFinite(fromT) && Number.isFinite(toT) && fromT <= toT;
}
