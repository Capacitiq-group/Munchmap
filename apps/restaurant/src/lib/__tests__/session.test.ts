import { describe, expect, it } from "vitest";
import {
  PENDING_COOKIE_NAME,
  PENDING_MFA_TTL_MS,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
  SESSION_TTL_MS,
  coercePendingMfaPayload,
  coercePortalSessionPayload,
  createPendingMfaPayload,
  createPortalSessionPayload,
  isPendingMfaValid,
  isPortalSessionActive,
  pendingMfaSecondsLeft,
  portalSessionSecondsLeft,
} from "../session-core.js";

const NOW = 1_700_000_000_000;

describe("session constants", () => {
  it("uses the portal cookie names", () => {
    expect(SESSION_COOKIE_NAME).toBe("munchmap_portal");
    expect(PENDING_COOKIE_NAME).toBe("munchmap_portal_pending");
  });

  it("uses a 12 hour session and a 5 minute pending window", () => {
    expect(SESSION_MAX_AGE_SECONDS).toBe(60 * 60 * 12);
    expect(SESSION_TTL_MS).toBe(SESSION_MAX_AGE_SECONDS * 1000);
    expect(PENDING_MFA_TTL_MS).toBe(5 * 60 * 1000);
  });
});

describe("portal session payloads", () => {
  it("creates an absolute expiry 12 hours out", () => {
    const payload = createPortalSessionPayload("tok", "user-1", NOW);
    expect(payload).toEqual({
      token: "tok",
      userId: "user-1",
      expiresAt: NOW + SESSION_TTL_MS,
    });
  });

  it("is active before expiry and inactive after it", () => {
    const payload = createPortalSessionPayload("tok", "user-1", NOW);
    expect(isPortalSessionActive(payload, NOW)).toBe(true);
    expect(isPortalSessionActive(payload, NOW + SESSION_TTL_MS - 1)).toBe(true);
    expect(isPortalSessionActive(payload, NOW + SESSION_TTL_MS)).toBe(false);
    expect(isPortalSessionActive(payload, NOW + SESSION_TTL_MS + 60_000)).toBe(false);
  });

  it("rejects sessions with missing token, user or expiry", () => {
    expect(isPortalSessionActive(null, NOW)).toBe(false);
    expect(isPortalSessionActive(undefined, NOW)).toBe(false);
    expect(isPortalSessionActive({ token: "", userId: "u", expiresAt: NOW + 1000 }, NOW)).toBe(false);
    expect(isPortalSessionActive({ token: "t", userId: "", expiresAt: NOW + 1000 }, NOW)).toBe(false);
    expect(isPortalSessionActive({ token: "t", userId: "u", expiresAt: NOW }, NOW)).toBe(false);
    expect(
      isPortalSessionActive({ token: "t", userId: "u", expiresAt: Number.NaN }, NOW),
    ).toBe(false);
  });

  it("computes whole seconds left without going negative", () => {
    const payload = createPortalSessionPayload("tok", "user-1", NOW);
    expect(portalSessionSecondsLeft(payload, NOW)).toBe(SESSION_MAX_AGE_SECONDS);
    expect(portalSessionSecondsLeft(payload, NOW + 1_500)).toBe(SESSION_MAX_AGE_SECONDS - 2);
    expect(portalSessionSecondsLeft(payload, NOW + SESSION_TTL_MS + 5_000)).toBe(0);
    expect(portalSessionSecondsLeft(null, NOW)).toBe(0);
  });
});

describe("pending MFA payloads", () => {
  it("creates an absolute expiry 5 minutes out", () => {
    const payload = createPendingMfaPayload("ptok", "user-1", "a@b.co", NOW);
    expect(payload).toEqual({
      token: "ptok",
      userId: "user-1",
      email: "a@b.co",
      expiresAt: NOW + PENDING_MFA_TTL_MS,
    });
  });

  it("is valid only inside the 5 minute window", () => {
    const payload = createPendingMfaPayload("ptok", "user-1", "a@b.co", NOW);
    expect(isPendingMfaValid(payload, NOW)).toBe(true);
    expect(isPendingMfaValid(payload, NOW + PENDING_MFA_TTL_MS - 1)).toBe(true);
    expect(isPendingMfaValid(payload, NOW + PENDING_MFA_TTL_MS)).toBe(false);
  });

  it("expires independently of a long-lived main session", () => {
    const pending = createPendingMfaPayload("ptok", "user-1", "a@b.co", NOW);
    const session = createPortalSessionPayload("tok", "user-1", NOW);
    const later = NOW + PENDING_MFA_TTL_MS + 1;
    expect(isPendingMfaValid(pending, later)).toBe(false);
    expect(isPortalSessionActive(session, later)).toBe(true);
  });

  it("rejects pending payloads missing any field", () => {
    expect(isPendingMfaValid(null, NOW)).toBe(false);
    expect(isPendingMfaValid({ token: "", userId: "u", email: "e", expiresAt: NOW + 1 }, NOW)).toBe(false);
    expect(isPendingMfaValid({ token: "t", userId: "", email: "e", expiresAt: NOW + 1 }, NOW)).toBe(false);
  });

  it("computes pending seconds left, floored at zero", () => {
    const payload = createPendingMfaPayload("ptok", "user-1", "a@b.co", NOW);
    expect(pendingMfaSecondsLeft(payload, NOW)).toBe(300);
    expect(pendingMfaSecondsLeft(payload, NOW + PENDING_MFA_TTL_MS)).toBe(0);
  });
});

describe("cookie payload coercion", () => {
  it("normalises partially populated session cookies", () => {
    expect(coercePortalSessionPayload({ token: "t", userId: "u", expiresAt: NOW })).toEqual({
      token: "t",
      userId: "u",
      expiresAt: NOW,
    });
    expect(coercePortalSessionPayload({ token: "t" })).toBeNull();
    expect(coercePortalSessionPayload(null)).toBeNull();
    expect(
      coercePortalSessionPayload({ token: "t", userId: "u", expiresAt: "soon" as unknown as number }),
    ).toBeNull();
  });

  it("normalises partially populated pending cookies", () => {
    expect(
      coercePendingMfaPayload({ token: "t", userId: "u", email: "e", expiresAt: NOW }),
    ).toEqual({ token: "t", userId: "u", email: "e", expiresAt: NOW });
    expect(coercePendingMfaPayload({ token: "t", userId: "u", expiresAt: NOW })).toBeNull();
    expect(coercePendingMfaPayload(undefined)).toBeNull();
  });
});
