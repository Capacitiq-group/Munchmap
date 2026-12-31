/** Review edit window (iteration 6 §B1) — 24h boundary inside/outside. */
import { describe, expect, it } from "vitest";
import { REVIEW_EDIT_WINDOW_MS, reviewEditWindow, reviewEditLabel } from "../src/lib/review-edit";

const T0 = Date.parse("2026-01-01T10:00:00.000Z");

describe("reviewEditWindow", () => {
  it("is editable inside the 24h window", () => {
    const w = reviewEditWindow("2026-01-01T10:00:00.000Z", T0 + 23 * 60 * 60 * 1000);
    expect(w.state).toBe("editable");
    if (w.state === "editable") expect(w.hoursLeft).toBe(1);
  });

  it("expires just after 24h (matches the server's > comparison)", () => {
    expect(reviewEditWindow("2026-01-01T10:00:00.000Z", T0 + REVIEW_EDIT_WINDOW_MS + 1).state).toBe("expired");
  });

  it("is still editable at exactly 24h (server: elapsed > WINDOW)", () => {
    expect(reviewEditWindow("2026-01-01T10:00:00.000Z", T0 + REVIEW_EDIT_WINDOW_MS).state).toBe("editable");
  });

  it("treats unparsable/missing timestamps as expired", () => {
    expect(reviewEditWindow("", T0).state).toBe("expired");
    expect(reviewEditWindow("not-a-date", T0).state).toBe("expired");
  });

  it("labels the button honestly", () => {
    expect(reviewEditLabel({ state: "editable", hoursLeft: 5 })).toBe("Edit review");
    expect(reviewEditLabel({ state: "expired" })).toBe("Editing window closed (24h)");
  });
});
