import { describe, expect, it } from "vitest";

import {
  constantTimeEquals,
  decryptSecret,
  encryptSecret,
  hashValue,
} from "../src/auth/crypto.server.js";
import {
  createEmailToken,
  peekTokenUserId,
  readEmailToken,
  RESET_TTL_MS,
  VERIFY_TTL_MS,
} from "../src/auth/tokens.server.js";
import { consumeRateLimit, RATE_LIMITS, resetRateLimit, _resetAllRateLimits } from "../src/auth/rate-limit.server.js";
import { passwordSchema, registerSchema } from "../src/auth/validation.js";
import { collectRequestSignals } from "../src/auth/request-signals.server.js";

const SESSION_SECRET = "unit-test-session-secret-0123456789abcdef";

describe("auth crypto", () => {
  it("round-trips AES-256-GCM secrets", () => {
    const secret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
    const enc = encryptSecret(secret, SESSION_SECRET);
    expect(enc.startsWith("v1:")).toBe(true);
    expect(decryptSecret(enc, SESSION_SECRET)).toBe(secret);
  });

  it("produces different ciphertexts per call (random IV)", () => {
    expect(encryptSecret("x", SESSION_SECRET)).not.toBe(encryptSecret("x", SESSION_SECRET));
  });

  it("rejects tampered payloads", () => {
    const enc = encryptSecret("totp-secret", SESSION_SECRET);
    const parts = enc.split(":");
    parts[3] = Buffer.from("tampered").toString("base64");
    expect(() => decryptSecret(parts.join(":"), SESSION_SECRET)).toThrow();
  });

  it("hashValue is salted and stable", () => {
    expect(hashValue(SESSION_SECRET, "Device")).toBe(hashValue(SESSION_SECRET, "device"));
    expect(hashValue(SESSION_SECRET, "a")).not.toBe(hashValue("other-secret", "a"));
  });

  it("constantTimeEquals is safe", () => {
    expect(constantTimeEquals("abc", "abc")).toBe(true);
    expect(constantTimeEquals("abc", "abd")).toBe(false);
    expect(constantTimeEquals("abc", "abcd")).toBe(false);
  });
});

describe("email tokens", () => {
  it("verifies a fresh verification token", () => {
    const token = createEmailToken(SESSION_SECRET, "verify_email", "user1", VERIFY_TTL_MS, "unverified");
    expect(readEmailToken(SESSION_SECRET, "verify_email", token, "unverified")).toEqual({ userId: "user1" });
  });

  it("rejects the wrong binding (single-use semantics)", () => {
    const token = createEmailToken(SESSION_SECRET, "verify_email", "user1", VERIFY_TTL_MS, "unverified");
    expect(readEmailToken(SESSION_SECRET, "verify_email", token, "something-else")).toMatchObject({ error: "invalid_signature" });
  });

  it("rejects reset tokens created against an old `updated` value", () => {
    const token = createEmailToken(SESSION_SECRET, "reset_password", "user2", RESET_TTL_MS, "1700000000000");
    // After a password change, `updated` moves -> binding differs -> invalid.
    expect(readEmailToken(SESSION_SECRET, "reset_password", token, "1700000009999")).toMatchObject({ error: "invalid_signature" });
  });

  it("rejects expired tokens", () => {
    const token = createEmailToken(SESSION_SECRET, "verify_email", "user3", -1, "unverified");
    expect(readEmailToken(SESSION_SECRET, "verify_email", token, "unverified")).toMatchObject({ error: "expired" });
  });

  it("rejects tampered signatures", () => {
    const token = createEmailToken(SESSION_SECRET, "verify_email", "user4", VERIFY_TTL_MS, "unverified");
    const forged = `${token.slice(0, -4)}AAAA`;
    expect(readEmailToken(SESSION_SECRET, "verify_email", forged, "unverified")).toMatchObject({ error: "invalid_signature" });
  });

  it("peeks the user id without validating", () => {
    const token = createEmailToken(SESSION_SECRET, "verify_email", "user5", VERIFY_TTL_MS, "unverified");
    expect(peekTokenUserId(token)).toBe("user5");
    expect(peekTokenUserId("garbage")).toBeNull();
  });
});

describe("rate limits", () => {
  it("enforces the login limit from the portal", () => {
    _resetAllRateLimits();
    expect(RATE_LIMITS.login).toEqual({ max: 10, windowMs: 10 * 60 * 1000 });
    const key = ["k1"];
    for (let i = 0; i < 10; i++) {
      expect(consumeRateLimit("login", key, 1000 + i)).toEqual({ allowed: true });
    }
    const blocked = consumeRateLimit("login", key, 1111);
    expect(blocked.allowed).toBe(false);
  });

  it("separates limits per key", () => {
    _resetAllRateLimits();
    for (let i = 0; i < 10; i++) consumeRateLimit("login", ["a"], 1000 + i);
    expect(consumeRateLimit("login", ["b"], 1000).allowed).toBe(true);
  });

  it("resetRateLimit clears after success", () => {
    _resetAllRateLimits();
    for (let i = 0; i < 10; i++) consumeRateLimit("login", ["c"], 1000 + i);
    expect(consumeRateLimit("login", ["c"], 2000).allowed).toBe(false);
    resetRateLimit("login", ["c"]);
    expect(consumeRateLimit("login", ["c"], 2100).allowed).toBe(true);
  });
});

describe("validation schemas", () => {
  it("password requires 10+ chars with a number and a letter", () => {
    expect(passwordSchema.safeParse("short1").success).toBe(false);
    expect(passwordSchema.safeParse("longenoughpassword").success).toBe(false);
    expect(passwordSchema.safeParse("12345678901").success).toBe(false);
    expect(passwordSchema.safeParse("passw0rdlong").success).toBe(true);
  });

  it("register requires matching passwords", () => {
    const ok = registerSchema.safeParse({
      name: "Test",
      restaurantName: "Kitchen",
      email: "a@b.co.za",
      password: "passw0rdlong",
      passwordConfirm: "passw0rdlong",
    });
    expect(ok.success).toBe(true);
    const bad = registerSchema.safeParse({
      name: "Test",
      restaurantName: "Kitchen",
      email: "a@b.co.za",
      password: "passw0rdlong",
      passwordConfirm: "different",
    });
    expect(bad.success).toBe(false);
  });
});

describe("request signals", () => {
  it("hashes device and ip, never stores raw values", () => {
    const signals = collectRequestSignals({
      "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1",
      "x-forwarded-for": "102.65.12.9",
      "cf-ipcountry": "ZA",
    });
    expect(signals.deviceSummary).toBe("Safari on iOS");
    expect(signals.approximateLocation).toBe("Approximately ZA");
    expect(signals.ipHash).not.toContain("102.65.12.9");
    expect(signals.deviceHash).toMatch(/^[0-9a-f]{64}$/);
  });
});
