import { describe, expect, it } from "vitest";
import {
  budgetDashboardView,
  feeBreakdownRows,
  feeReportRows,
  formatUnmetRequirements,
  humanizeFeeIdentifier,
  humanizeReportReason,
  humanizeRefundMechanism,
  humanizeRefundStatus,
  isValidDateRange,
  refundDecision,
  validateRefundAmountCents,
  type FeeReportTotals,
} from "../src/lib/validation";

describe("refund amount validation", () => {
  it("accepts empty input as a full refund", () => {
    expect(validateRefundAmountCents(undefined, 14990)).toEqual({ ok: true });
    expect(validateRefundAmountCents("", 14990)).toEqual({ ok: true });
  });

  it("converts rands to integer cents", () => {
    expect(validateRefundAmountCents("149.90", 14990)).toEqual({ ok: true, cents: 14990 });
    expect(validateRefundAmountCents("200", 29990)).toEqual({ ok: true, cents: 20000 });
    expect(validateRefundAmountCents(74.99, 7499)).toEqual({ ok: true, cents: 7499 });
  });

  it("rejects non-numeric input", () => {
    expect(validateRefundAmountCents("abc", 1000).ok).toBe(false);
    expect(validateRefundAmountCents(Number.NaN, 1000).ok).toBe(false);
  });

  it("rejects zero and negative amounts", () => {
    expect(validateRefundAmountCents("0", 1000).ok).toBe(false);
    expect(validateRefundAmountCents("-5", 1000).ok).toBe(false);
  });

  it("rejects amounts above the order total", () => {
    const result = validateRefundAmountCents("150", 14990);
    expect(result.ok).toBe(false);
    expect(result.error).toContain("cannot exceed");
  });

  it("rejects when the order has no payable total", () => {
    expect(validateRefundAmountCents("10", 0).ok).toBe(false);
    expect(validateRefundAmountCents("10", 99.9).ok).toBe(false);
  });
});

describe("approval-requirements formatter", () => {
  it("formats the AdminError requirements_unmet list", () => {
    expect(formatUnmetRequirements("kyc_approved, documents_approved")).toEqual([
      "KYC identity verification approved (Didit)",
      "Documents approved (Certificate of Acceptability + premises)",
    ]);
  });

  it("handles single requirements and unknown keys", () => {
    expect(formatUnmetRequirements("payout_account_verified")).toEqual(["Payout account captured"]);
    expect(formatUnmetRequirements("mystery_gate")).toEqual(["mystery_gate"]);
  });

  it("ignores whitespace and empty segments", () => {
    expect(formatUnmetRequirements("  kyc_approved ,  , ")).toEqual([
      "KYC identity verification approved (Didit)",
    ]);
    expect(formatUnmetRequirements("")).toEqual([]);
  });
});

describe("fee report rows", () => {
  const report: FeeReportTotals = {
    lowOrderFeeCents: 1800,
    coordinationFeeCents: 2400,
    commissionCents: 0,
    individualServiceFeeCents: 0,
    ordersCount: 12,
    from: "2026-12-01T00:00:00.000Z",
    to: "2026-12-31T23:59:59.999Z",
  };

  it("shows engine totals and locked zero rows", () => {
    const rows = feeReportRows(report);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({ label: "Low-order fees collected", cents: 1800 });
    expect(rows[1]).toMatchObject({ label: "Group-order coordination fees collected", cents: 2400 });
  });

  it("always renders commission and individual service fee as R0 (locked)", () => {
    const rows = feeReportRows(report);
    const commission = rows.find((r) => r.label === "Restaurant commission");
    const individual = rows.find((r) => r.label === "Individual service fee");
    expect(commission).toMatchObject({ cents: 0, note: "R0.00 (locked)" });
    expect(individual).toMatchObject({ cents: 0, note: "R0.00 (always zero)" });
  });

  it("keeps zeros even if a buggy ledger ever contained values", () => {
    const buggy = { ...report, commissionCents: 500, individualServiceFeeCents: 900 };
    const rows = feeReportRows(buggy);
    expect(rows.find((r) => r.label === "Restaurant commission")?.cents).toBe(0);
    expect(rows.find((r) => r.label === "Individual service fee")?.cents).toBe(0);
  });
});

describe("date range validation", () => {
  it("accepts ISO date pairs in order", () => {
    expect(isValidDateRange("2026-12-01", "2026-12-31")).toBe(true);
    expect(isValidDateRange("2026-12-01", "2026-12-01")).toBe(true);
  });

  it("rejects malformed dates and inverted ranges", () => {
    expect(isValidDateRange("01-12-2026", "2026-12-31")).toBe(false);
    expect(isValidDateRange("2026-12-31", "2026-12-01")).toBe(false);
    expect(isValidDateRange("", "")).toBe(false);
  });
});

describe("refund queue decision formatter", () => {
  it("allows approve and reject only for pending rows", () => {
    const pending = refundDecision("paystack_refund", "pending");
    expect(pending.canApprove).toBe(true);
    expect(pending.canReject).toBe(true);
    expect(pending.hint).toContain("Approve");
  });

  it("locks terminal statuses regardless of mechanism", () => {
    for (const status of ["processed", "failed", "reversed"]) {
      const decision = refundDecision("clawback", status);
      expect(decision.canApprove).toBe(false);
      expect(decision.canReject).toBe(false);
      expect(decision.hint).toContain("Terminal status");
    }
  });

  it("humanizes every mechanism and status in the schema selects", () => {
    expect(humanizeRefundMechanism("paystack_refund")).toBe("Paystack refund");
    expect(humanizeRefundMechanism("paystack_reversal")).toBe("Paystack reversal");
    expect(humanizeRefundMechanism("clawback")).toBe("Clawback");
    expect(humanizeRefundMechanism("invoice")).toBe("Invoice");
    expect(humanizeRefundMechanism("settlement_hold")).toBe("Settlement hold");
    expect(humanizeRefundMechanism("")).toBe("—");
    expect(humanizeRefundMechanism("mystery")).toBe("mystery");
    expect(humanizeRefundStatus("pending")).toBe("Pending");
    expect(humanizeRefundStatus("processed")).toBe("Processed");
    expect(humanizeRefundStatus("failed")).toBe("Failed");
    expect(humanizeRefundStatus("reversed")).toBe("Reversed");
    expect(humanizeRefundStatus("unknown")).toBe("unknown");
  });
});

describe("budget dashboard math", () => {
  const base = {
    monthKey: "2026-12",
    capCents: 40000,
    issuedCents: 10000,
    remainingCents: 30000,
    paused: false,
    mrrCents: 800000,
  };

  it("computes percent used and remaining under cap", () => {
    const view = budgetDashboardView(base);
    expect(view.percentUsed).toBe(25);
    expect(view.barPercent).toBe(25);
    expect(view.remainingCents).toBe(30000);
    expect(view.paused).toBe(false);
    expect(view.warning).toBeNull();
  });

  it("clamps the bar at 100% and warns when paused over cap", () => {
    const view = budgetDashboardView({ ...base, issuedCents: 45000, remainingCents: 0, paused: true });
    expect(view.percentUsed).toBe(112.5);
    expect(view.barPercent).toBe(100);
    expect(view.paused).toBe(true);
    expect(view.warning).toContain("paused");
    expect(view.remainingCents).toBe(0);
  });

  it("treats a zero cap with issuance as fully used and paused", () => {
    const view = budgetDashboardView({ ...base, capCents: 0, issuedCents: 500, remainingCents: 0 });
    expect(view.percentUsed).toBe(100);
    expect(view.barPercent).toBe(100);
    expect(view.paused).toBe(true);
  });

  it("warns at 90% of cap without pausing", () => {
    const view = budgetDashboardView({ ...base, issuedCents: 36000, remainingCents: 4000 });
    expect(view.percentUsed).toBe(90);
    expect(view.paused).toBe(false);
    expect(view.warning).toContain("Approaching");
  });

  it("tolerates missing/negative numbers defensively", () => {
    const view = budgetDashboardView({ ...base, capCents: -1, issuedCents: Number.NaN, remainingCents: -5 });
    expect(view.capCents).toBe(0);
    expect(view.issuedCents).toBe(0);
    expect(view.remainingCents).toBe(0);
    expect(view.percentUsed).toBe(0);
    expect(view.paused).toBe(true);
  });
});

describe("fee report row shape", () => {
  const report: FeeReportTotals = {
    lowOrderFeeCents: 900,
    coordinationFeeCents: 1200,
    commissionCents: 0,
    individualServiceFeeCents: 0,
    ordersCount: 4,
    from: "2026-12-01T00:00:00.000Z",
    to: "2026-12-31T23:59:59.999Z",
  };

  it("renders per-identifier breakdown rows with humanized labels", () => {
    const rows = feeBreakdownRows([
      { identifier: "GROUP_ORDER_COORDINATION_FEE", count: 3, totalCents: 1200 },
      { identifier: "LOW_ORDER_FEE", count: 1, totalCents: 900 },
    ]);
    expect(rows[0]).toMatchObject({ label: "Group-order coordination fee", cents: 1200, note: "3 fee lines" });
    expect(rows[1]).toMatchObject({ label: "Low-order fee", cents: 900, note: "1 fee line" });
    expect(humanizeFeeIdentifier("UNKNOWN_FEE")).toBe("unknown fee");
  });

  it("keeps commission and individual service fee rows locked to zero even when the breakdown ledger carries them", () => {
    const breakdown = feeBreakdownRows([
      { identifier: "RESTAURANT_COMMISSION", count: 1, totalCents: 500 },
      { identifier: "INDIVIDUAL_SERVICE_FEE", count: 1, totalCents: 700 },
    ]);
    // The breakdown PROVES what the ledger contains...
    expect(breakdown.find((r) => r.label === "Restaurant commission")?.cents).toBe(500);
    expect(breakdown.find((r) => r.label === "Individual service fee")?.cents).toBe(700);
    // ...but the totals table stays locked at zero.
    const rows = feeReportRows({ ...report, commissionCents: 500, individualServiceFeeCents: 700 });
    expect(rows.find((r) => r.label === "Restaurant commission")).toMatchObject({ cents: 0, note: "R0.00 (locked)" });
    expect(rows.find((r) => r.label === "Individual service fee")).toMatchObject({ cents: 0, note: "R0.00 (always zero)" });
  });
});

describe("content report reason humanizer", () => {
  it("maps every reason select value to a human label", () => {
    expect(humanizeReportReason("misleading_image")).toBe("Misleading image");
    expect(humanizeReportReason("ai_misrepresentation")).toBe("AI misrepresentation");
    expect(humanizeReportReason("inappropriate_content")).toBe("Inappropriate content");
    expect(humanizeReportReason("copyright")).toBe("Copyright");
    expect(humanizeReportReason("wrong_info")).toBe("Wrong info");
    expect(humanizeReportReason("other")).toBe("Other");
  });

  it("falls back to underscore humanizing for unknown reasons", () => {
    expect(humanizeReportReason("brand_new_reason")).toBe("brand new reason");
    expect(humanizeReportReason("")).toBe("Other");
  });
});
