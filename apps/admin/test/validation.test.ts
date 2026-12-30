import { describe, expect, it } from "vitest";
import {
  feeReportRows,
  formatUnmetRequirements,
  isValidDateRange,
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
