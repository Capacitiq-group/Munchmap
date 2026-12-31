import { describe, expect, it } from "vitest";
import { buildOrderFilters, describeFilterResults, hasActiveFilters } from "../order-filters.js";

describe("order filter payload builder", () => {
  it("normalises a full filter set", () => {
    const result = buildOrderFilters({
      query: " MM-2F8A ",
      from: "2026-01-01",
      to: "2026-01-31",
      status: "preparing",
      channel: "WAITER",
    });
    expect(result).toEqual({
      ok: true,
      filters: {
        query: "MM-2F8A",
        from: "2026-01-01",
        to: "2026-01-31",
        status: "preparing",
        channel: "WAITER",
      },
    });
  });

  it("strips characters that could break the PocketBase filter quoting", () => {
    const result = buildOrderFilters({ query: 'MM" \\ admin' });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.filters.query).not.toMatch(/["\\]/);
  });

  it("caps the query length", () => {
    const result = buildOrderFilters({ query: "x".repeat(200) });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.filters.query.length).toBeLessThanOrEqual(40);
  });

  it("rejects malformed dates and inverted ranges", () => {
    expect(buildOrderFilters({ from: "01/01/2026" }).ok).toBe(false);
    expect(buildOrderFilters({ to: "20260131" }).ok).toBe(false);
    expect(buildOrderFilters({ from: "2026-01-31", to: "2026-01-01" }).ok).toBe(false);
  });

  it("rejects unknown status and channel facets", () => {
    expect(buildOrderFilters({ status: "teleported" }).ok).toBe(false);
    expect(buildOrderFilters({ channel: "TELEPATHY" }).ok).toBe(false);
  });

  it("blank facets mean no filter", () => {
    const result = buildOrderFilters({});
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.filters).toEqual({ query: "", from: "", to: "", status: "", channel: "" });
      expect(hasActiveFilters(result.filters)).toBe(false);
    }
  });

  it("detects active filters", () => {
    expect(hasActiveFilters({ query: "MM", from: "", to: "", status: "", channel: "" })).toBe(true);
    expect(hasActiveFilters({ query: "", from: "", to: "2026-01-01", status: "", channel: "" })).toBe(true);
  });
});

describe("results count line", () => {
  it("describes the match count", () => {
    expect(describeFilterResults(0)).toBe("No orders match these filters.");
    expect(describeFilterResults(1)).toBe("1 order matches.");
    expect(describeFilterResults(7)).toBe("7 orders match.");
  });
});
