import { describe, expect, it } from "vitest";
import {
  buildReturnTo,
  isSessionExpiredCode,
  loginPathWithReturnTo,
  notFoundCopy,
  parseReturnTo,
  safeInternalPath,
  sessionExpiredNotice,
} from "../routing.js";

describe("returnTo builder/parser", () => {
  it("round-trips an app path", () => {
    const encoded = buildReturnTo("/app/orders");
    expect(encoded).toBe(encodeURIComponent("/app/orders"));
    expect(parseReturnTo(encoded)).toBe("/app/orders");
  });

  it("falls back to the dashboard for missing values", () => {
    expect(parseReturnTo(undefined)).toBe("/app/dashboard");
    expect(parseReturnTo(null)).toBe("/app/dashboard");
    expect(parseReturnTo("")).toBe("/app/dashboard");
    expect(buildReturnTo("")).toBe(encodeURIComponent("/app/dashboard"));
  });

  it("never returns an external or protocol-relative target (open-redirect guard)", () => {
    expect(parseReturnTo("https://evil.example")).toBe("/app/dashboard");
    expect(parseReturnTo("//evil.example")).toBe("/app/dashboard");
    expect(parseReturnTo("javascript:alert(1)")).toBe("/app/dashboard");
    expect(parseReturnTo(encodeURIComponent("https://evil.example"))).toBe("/app/dashboard");
  });

  it("accepts same-app absolute paths only", () => {
    expect(safeInternalPath("/app/staff")).toBe(true);
    expect(safeInternalPath("/auth/login")).toBe(true);
    expect(safeInternalPath("app/orders")).toBe(false);
    expect(safeInternalPath("//host")).toBe(false);
    expect(safeInternalPath("/a b")).toBe(false);
  });

  it("builds the full login URL for a protected location", () => {
    expect(loginPathWithReturnTo("/app/tables")).toBe(
      `/auth/login?returnTo=${encodeURIComponent("/app/tables")}`,
    );
  });
});

describe("404 helper", () => {
  it("produces the shared copy", () => {
    const copy = notFoundCopy();
    expect(copy.code).toBe("404");
    expect(copy.title).toBe("Page not found");
    expect(copy.message).toContain("doesn't exist");
  });

  it("mentions the requested path without query/hash", () => {
    const copy = notFoundCopy("/app/nope?x=1#frag");
    expect(copy.message).toContain("/app/nope");
    expect(copy.message).not.toContain("x=1");
  });
});

describe("session-expired mapping", () => {
  it("maps invalid_credentials onto the session-expired notice", () => {
    expect(isSessionExpiredCode("invalid_credentials")).toBe(true);
    expect(sessionExpiredNotice("invalid_credentials")).toContain("session has expired");
  });

  it("leaves other codes untouched", () => {
    expect(isSessionExpiredCode("forbidden")).toBe(false);
    expect(sessionExpiredNotice("forbidden")).toBeNull();
    expect(sessionExpiredNotice("unexpected")).toBeNull();
  });
});
