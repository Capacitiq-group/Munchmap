import { describe, expect, it } from "vitest";
import {
  AUDIT_ACTIONS,
  buildAuditLogPayload,
  buildKycOverridePayload,
  buildSupportEmail,
  buildSupportResponsePayload,
  deriveSuspensionState,
  escapePbFilter,
  filterUsersByEmail,
  humanizeAuditAction,
} from "../src/lib/audit";

const baseAudit = {
  actor: "abc123def456ghi",
  targetCollection: "restaurants",
  targetId: "rest789klmno",
  reason: "Didit outage blocking pilot launch",
};

describe("audit-log payload builder", () => {
  it("accepts every action in the admin_audit_log select", () => {
    expect(AUDIT_ACTIONS).toHaveLength(7);
    for (const action of AUDIT_ACTIONS) {
      const built = buildAuditLogPayload({ ...baseAudit, action });
      expect(built.ok).toBe(true);
      if (!built.ok) continue;
      expect(built.payload.action).toBe(action);
      expect(built.payload.target_collection).toBe("restaurants");
      expect(built.payload.target_id).toBe("rest789klmno");
      expect(built.payload.reason).toBe("Didit outage blocking pilot launch");
      expect(built.payload.actor).toBe("abc123def456ghi");
    }
  });

  it("requires a reason — blank or whitespace reasons are rejected", () => {
    for (const reason of ["", "   "]) {
      const built = buildAuditLogPayload({ ...baseAudit, action: "kyc_override", reason });
      expect(built.ok).toBe(false);
      if (built.ok) continue;
      expect(built.error).toContain("reason is required");
    }
  });

  it("rejects unknown actions before anything reaches the database", () => {
    const built = buildAuditLogPayload({ ...baseAudit, action: "delete_everything" });
    expect(built.ok).toBe(false);
    if (built.ok) return;
    expect(built.error).toContain("unknown audit action");
    expect(built.error).toContain("kyc_override");
  });

  it("requires a valid actor and PocketBase-style target id", () => {
    expect(buildAuditLogPayload({ ...baseAudit, action: "kyc_override", actor: "" }).ok).toBe(false);
    expect(
      buildAuditLogPayload({ ...baseAudit, action: "kyc_override", actor: "bad actor; DROP" }).ok,
    ).toBe(false);
    expect(
      buildAuditLogPayload({ ...baseAudit, action: "kyc_override", targetId: 'x" || "1' }).ok,
    ).toBe(false);
    expect(buildAuditLogPayload({ ...baseAudit, action: "kyc_override", targetId: "" }).ok).toBe(false);
  });

  it("clamps long reasons to the 500-char schema maximum", () => {
    const built = buildAuditLogPayload({ ...baseAudit, action: "force_renew", reason: "r".repeat(800) });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.payload.reason).toHaveLength(500);
  });
});

describe("KYC-override payload builder", () => {
  it("sets the full approved state for an existing kyc row", () => {
    const payload = buildKycOverridePayload();
    expect(payload).toEqual({
      didit_status: "Approved",
      overall_status: "approved",
      is_live: true,
      coa_status: "approved",
      premises_status: "approved",
    });
    expect(payload.trader_type).toBeUndefined();
  });

  it("includes a trader_type only when creating the kyc row (required field)", () => {
    const payload = buildKycOverridePayload({ creatingKycRow: true });
    expect(payload.trader_type).toBe("sole_trader");
    expect(payload.didit_status).toBe("Approved");
    expect(payload.overall_status).toBe("approved");
    expect(payload.is_live).toBe(true);
    expect(payload.coa_status).toBe("approved");
    expect(payload.premises_status).toBe("approved");
  });
});

describe("support-response builder", () => {
  it("builds a responded payload from trimmed text", () => {
    const built = buildSupportResponsePayload("  Refund processed — allow 5-7 days.  ");
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.payload).toEqual({
      response: "Refund processed — allow 5-7 days.",
      status: "responded",
    });
  });

  it("rejects empty responses (a ticket cannot be marked responded with no text)", () => {
    expect(buildSupportResponsePayload("").ok).toBe(false);
    expect(buildSupportResponsePayload("   \n\t ").ok).toBe(false);
  });

  it("clamps the response to the 2000-char schema maximum", () => {
    const built = buildSupportResponsePayload("x".repeat(2500));
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.payload.response).toHaveLength(2000);
    expect(built.payload.status).toBe("responded");
  });

  it("builds a reply email with category and order context", () => {
    const email = buildSupportEmail({
      customerEmail: "customer@example.com",
      category: "order_issue",
      orderReference: "MM-AB12CD34",
      response: "Your order was re-sent <free> of charge.",
    });
    expect(email.to).toBe("customer@example.com");
    expect(email.subject).toContain("Order issue");
    expect(email.subject).toContain("MM-AB12CD34");
    expect(email.html).toContain("Your order was re-sent &lt;free&gt; of charge.");
    expect(email.text).toContain("order MM-AB12CD34");
    expect(email.text).toContain("Your order was re-sent <free> of charge.");
  });

  it("omits the order suffix when the ticket has no linked order", () => {
    const email = buildSupportEmail({
      customerEmail: "c@example.com",
      category: "feedback",
      response: "Thanks for the feedback!",
    });
    expect(email.subject).not.toContain("order");
    expect(email.subject).toContain("Feedback");
  });
});

describe("user-search filter helper", () => {
  const rows = [
    { email: "Thabo@example.com", name: "Thabo" },
    { email: "lerato@munchmap.example", name: "Lerato" },
    { email: "staff@MUNCHMAP.example", name: "Staff" },
  ];

  it("matches email substrings case-insensitively", () => {
    expect(filterUsersByEmail(rows, "thabo")).toHaveLength(1);
    expect(filterUsersByEmail(rows, "MUNCHMAP")[0]?.name).toBe("Lerato");
    expect(filterUsersByEmail(rows, "@munchmap.example")).toHaveLength(2);
  });

  it("returns every row for a blank query", () => {
    expect(filterUsersByEmail(rows, "")).toHaveLength(3);
    expect(filterUsersByEmail(rows, "   ")).toHaveLength(3);
  });

  it("returns nothing when no email matches", () => {
    expect(filterUsersByEmail(rows, "nobody@nowhere")).toHaveLength(0);
  });

  it("escapes quotes and backslashes for PocketBase filter interpolation", () => {
    expect(escapePbFilter('a"b')).toBe('a\\"b');
    expect(escapePbFilter("a\\b")).toBe("a\\\\b");
  });
});

describe("suspension-state derivation from audit rows", () => {
  const audit = (action: string, createdAt: string) => ({ action, createdAt });

  it("returns null for a user with no suspension history", () => {
    expect(deriveSuspensionState([])).toBeNull();
    expect(deriveSuspensionState([audit("kyc_override", "2026-01-01T00:00:00Z")])).toBeNull();
  });

  it("is suspended when the latest entry is user_suspended", () => {
    const state = deriveSuspensionState([
      audit("user_suspended", "2026-03-05T10:00:00Z"),
      audit("user_reinstated", "2026-03-01T10:00:00Z"),
    ]);
    expect(state).toEqual({
      suspended: true,
      lastAction: "user_suspended",
      changedAt: "2026-03-05T10:00:00Z",
    });
  });

  it("is NOT suspended when a reinstated row is newer", () => {
    const state = deriveSuspensionState([
      audit("user_suspended", "2026-03-01T10:00:00Z"),
      audit("user_reinstated", "2026-03-02T10:00:00Z"),
    ]);
    expect(state?.suspended).toBe(false);
    expect(state?.lastAction).toBe("user_reinstated");
  });

  it("ignores unrelated actions and handles rows without timestamps", () => {
    const state = deriveSuspensionState([
      audit("subscription_paid", "2026-05-01T00:00:00Z"),
      audit("user_suspended", ""),
    ]);
    expect(state?.suspended).toBe(true);
    expect(state?.changedAt).toBe("");
  });

  it("treats two suspended rows deterministically (latest wins)", () => {
    const state = deriveSuspensionState([
      audit("user_suspended", "2026-01-10T00:00:00Z"),
      audit("user_suspended", "2026-02-20T00:00:00Z"),
    ]);
    expect(state?.changedAt).toBe("2026-02-20T00:00:00Z");
  });
});

describe("audit action humanizer", () => {
  it("maps all seven actions to labels", () => {
    expect(humanizeAuditAction("kyc_override")).toBe("Manual KYC override");
    expect(humanizeAuditAction("subscription_waiver")).toBe("Pilot billing waiver set");
    expect(humanizeAuditAction("subscription_paid")).toBe("Subscription marked paid");
    expect(humanizeAuditAction("trial_extended")).toBe("Trial extended +14 days");
    expect(humanizeAuditAction("force_renew")).toBe("Forced renewal charge");
    expect(humanizeAuditAction("user_suspended")).toBe("User account suspended (audit)");
    expect(humanizeAuditAction("user_reinstated")).toBe("User account reinstated");
    expect(humanizeAuditAction("mystery")).toBe("mystery");
    expect(humanizeAuditAction("")).toBe("—");
  });
});
