/** Leads queue helpers (apps/admin/src/lib/leads.ts). */
import { describe, expect, it } from "vitest";
import {
  buildLeadFilter,
  canTransition,
  escapePbFilterLike,
  isNewLead,
  LEAD_STATUSES,
  LEAD_TYPE_LABELS,
} from "../src/lib/leads";

describe("buildLeadFilter", () => {
  it("composes the queue filter from the type and status facets", () => {
    expect(buildLeadFilter("restaurant_application", "new")).toBe(
      'type = "restaurant_application" && status = "new"',
    );
    expect(buildLeadFilter("all", "all")).toBe("");
    expect(buildLeadFilter("contact", "all")).toBe('type = "contact"');
    expect(buildLeadFilter("all", "closed")).toBe('status = "closed"');
  });

  it("adds an escaped free-text search across name/email/restaurant", () => {
    expect(buildLeadFilter("all", "all", "kasi kitchen")).toBe(
      '(name ~ "kasi kitchen" || email ~ "kasi kitchen" || restaurant_name ~ "kasi kitchen")',
    );
    // a stray quote cannot break the filter (and cannot match a name column)
    expect(buildLeadFilter("all", "all", 'sha"ky')).not.toContain('sha"');
    expect(buildLeadFilter("all", "all", 'sha"ky')).toContain("shaky");
  });
});

describe("lead status transitions", () => {
  it("allows new -> contacted/closed and back, vocabulary locked to the schema select", () => {
    expect(canTransition("new", "contacted")).toBe(true);
    expect(canTransition("new", "closed")).toBe(true);
    expect(canTransition("contacted", "closed")).toBe(true);
    expect(canTransition("closed", "new")).toBe(true);
    expect(canTransition("new", "new")).toBe(false);
    expect(LEAD_STATUSES).toEqual(["new", "contacted", "closed"]);
  });

  it("labels every lead type for the queue", () => {
    expect(LEAD_TYPE_LABELS.restaurant_application).toBe("Restaurant application");
    expect(LEAD_TYPE_LABELS.customer_waitlist).toBe("Customer waitlist");
    expect(LEAD_TYPE_LABELS.contact).toBe("Contact message");
  });
});

describe("escapePbFilterLike + isNewLead", () => {
  it("strips quotes and backslashes from free text", () => {
    expect(escapePbFilterLike('a"b\\c')).toBe("abc");
    expect(escapePbFilterLike("clean term")).toBe("clean term");
  });

  it("flags only new leads within 14 days as fresh work", () => {
    const now = Date.parse("2027-01-01T12:00:00Z");
    expect(isNewLead("new", "2027-01-01T08:00:00Z", now)).toBe(true);
    expect(isNewLead("new", "2026-12-01T08:00:00Z", now)).toBe(false);
    expect(isNewLead("contacted", "2027-01-01T08:00:00Z", now)).toBe(false);
    expect(isNewLead("new", "not-a-date", now)).toBe(false);
  });
});
