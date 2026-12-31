/** Support ticket payload builder (iteration 6 §B4). */
import { describe, expect, it } from "vitest";
import { buildSupportTicket, SUPPORT_CATEGORIES, SUPPORT_CONTACT_EMAIL } from "../src/lib/support";

describe("buildSupportTicket", () => {
  it("builds a valid payload with an order reference", () => {
    const built = buildSupportTicket({
      category: "order_issue",
      description: "My order arrived missing the drinks.",
      orderReference: "mm-abc12345",
    });
    expect(built.ok).toBe(true);
    if (built.ok) {
      expect(built.payload.category).toBe("order_issue");
      expect(built.payload.orderReference).toBe("MM-ABC12345");
    }
  });

  it("rejects unknown categories", () => {
    expect(buildSupportTicket({ category: "shouting", description: "This is a long enough description." })).toEqual({
      ok: false,
      error: "Pick a category for your request.",
    });
  });

  it("requires a substantial description", () => {
    expect(buildSupportTicket({ category: "payment", description: "too short" }).ok).toBe(false);
    expect(
      buildSupportTicket({ category: "payment", description: "x".repeat(2001) }).ok,
    ).toBe(false);
  });

  it("validates the optional order reference shape", () => {
    expect(
      buildSupportTicket({ category: "other", description: "A long enough description of the issue.", orderReference: "1234" }).ok,
    ).toBe(false);
  });

  it("accepts no order reference at all", () => {
    const built = buildSupportTicket({ category: "feedback", description: "Loved the group order flow, thanks!" });
    expect(built.ok).toBe(true);
    if (built.ok) expect(built.payload.orderReference).toBeUndefined();
  });

  it("locks the category vocabulary to the schema select", () => {
    expect(SUPPORT_CATEGORIES).toEqual(["order_issue", "payment", "refunds", "account", "feedback", "other"]);
  });

  it("exposes the fallback contact email constant", () => {
    expect(SUPPORT_CONTACT_EMAIL).toBe("support@munchmap.example.com");
  });
});
