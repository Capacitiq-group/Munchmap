/** Routing helpers (iteration 6 §C): returnTo, session expiry, 404 decision. */
import { describe, expect, it } from "vitest";
import {
  buildSignInRedirect,
  parseReturnTo,
  sessionExpiredRedirect,
  SessionExpiredError,
  notFoundDecision,
} from "../src/lib/routing";

describe("returnTo", () => {
  it("builds a sign-in href with an encoded returnTo", () => {
    const built = buildSignInRedirect("/order-status");
    expect(built.ok).toBe(true);
    if (built.ok) expect(built.href).toBe("/sign-in?returnTo=%2Forder-status");
  });

  it("adds the expired flag", () => {
    const built = buildSignInRedirect("/account", true);
    expect(built.ok).toBe(true);
    if (built.ok) expect(built.href).toBe("/sign-in?expired=1&returnTo=%2Faccount");
  });

  it("rejects non-local targets", () => {
    expect(buildSignInRedirect("https://evil.example").ok).toBe(false);
    expect(buildSignInRedirect("").ok).toBe(false);
    expect(buildSignInRedirect("javascript:alert(1)").ok).toBe(false);
  });

  it("parses and sanitizes returnTo", () => {
    expect(parseReturnTo("/restaurant/the-kitchen")).toEqual({ ok: true, path: "/restaurant/the-kitchen" });
    expect(parseReturnTo("//evil.example").path).toBe("/");
    expect(parseReturnTo("https://x.y").path).toBe("/");
    expect(parseReturnTo(undefined).path).toBe("/");
  });
});

describe("session expiry mapping", () => {
  it("maps the typed error to /sign-in?expired=1", () => {
    const err = new SessionExpiredError();
    expect(sessionExpiredRedirect(err, "/credits")).toBe("/sign-in?expired=1&returnTo=%2Fcredits");
  });

  it("matches the serialized marker (server fns cross the wire as plain Errors)", () => {
    const wire = new Error("SessionExpiredError: your session has expired — please sign in again.");
    expect(sessionExpiredRedirect(wire, "/support")).toBe("/sign-in?expired=1&returnTo=%2Fsupport");
    expect(sessionExpiredRedirect(new Error("boom"), "/support")).toBeNull();
    expect(sessionExpiredRedirect(null)).toBeNull();
  });
});

describe("404 decision", () => {
  it("renders the page only for found slugs", () => {
    expect(notFoundDecision(true)).toBe("render_page");
    expect(notFoundDecision(false)).toBe("render_not_found");
  });
});
