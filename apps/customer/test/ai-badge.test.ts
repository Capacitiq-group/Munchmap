import { describe, expect, it } from "vitest";
import { showAiBadge } from "../src/lib/ai-badge";

describe("AI badge visibility", () => {
  it("shows the badge when ai_disclosure is true", () => {
    expect(showAiBadge(true)).toBe(true);
  });

  it("hides the badge when ai_disclosure is false or missing", () => {
    expect(showAiBadge(false)).toBe(false);
    expect(showAiBadge(undefined)).toBe(false);
    expect(showAiBadge(null)).toBe(false);
  });

  it("treats truthy non-boolean values as hidden (strict bool field)", () => {
    expect(showAiBadge("true")).toBe(false);
    expect(showAiBadge(1)).toBe(false);
  });
});
