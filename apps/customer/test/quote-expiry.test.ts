import { describe, expect, it } from "vitest";
import { quoteNeedsRefresh } from "@munchmap/api";
import { quoteExpired, quoteMinutesLeft } from "../src/lib/quote-expiry";

describe("quote-expiry re-quote helper", () => {
  const NOW = 1_800_000_000_000; // fixed clock

  function quote(expiresInMs: number) {
    return {
      quote_id: "mock_uber_abc",
      fee_cents: 1200,
      eta_minutes: 35,
      expires_at: new Date(NOW + expiresInMs).toISOString(),
      deliverable: true,
    };
  }

  it("@munchmap/api quoteNeedsRefresh: expired quotes need a re-quote", () => {
    expect(quoteNeedsRefresh(quote(15 * 60 * 1000), NOW)).toBe(false);
    expect(quoteNeedsRefresh(quote(-1), NOW)).toBe(true);
  });

  it("quoteNeedsRefresh: unparsable expiry counts as stale", () => {
    expect(quoteNeedsRefresh({ ...quote(1000), expires_at: "not-a-date" }, NOW)).toBe(true);
  });

  it("the client mirror quoteExpired agrees with quoteNeedsRefresh", () => {
    const fresh = quote(15 * 60 * 1000);
    const expired = quote(-5000);
    expect(quoteExpired(fresh, NOW)).toBe(false);
    expect(quoteExpired(expired, NOW)).toBe(true);
    expect(quoteExpired(null, NOW)).toBe(true);
    expect(quoteExpired(undefined, NOW)).toBe(true);
    // Mirror and library agree on both sides of the boundary.
    expect(quoteExpired(quote(0), NOW)).toBe(quoteNeedsRefresh(quote(0), NOW));
  });

  it("quoteMinutesLeft reports whole minutes left, floored at 0", () => {
    expect(quoteMinutesLeft(quote(15 * 60 * 1000), NOW)).toBe(15);
    expect(quoteMinutesLeft(quote(90 * 1000), NOW)).toBe(1);
    expect(quoteMinutesLeft(quote(-1000), NOW)).toBe(0);
    expect(quoteMinutesLeft(null, NOW)).toBe(0);
  });

  it("checkout re-quote decision: expired before submit means re-fetch", () => {
    // The locked rule (iteration 3 §5): if expires_at passed before submit,
    // the client re-quotes; the server validates again either way.
    const heldQuote = quote(15 * 60 * 1000);
    const submitTime = NOW + 16 * 60 * 1000;
    expect(quoteExpired(heldQuote, submitTime)).toBe(true);
  });
});
