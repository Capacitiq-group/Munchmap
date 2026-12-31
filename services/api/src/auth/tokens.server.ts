/**
 * Single-use, HMAC-signed email link tokens — ported from the portal.
 * Nothing stored in the DB: `userId.expiresAt.signature` where the signature
 * is HMAC-SHA256 over [purpose, userId, expiresAt, binding]. A token binds to
 * account state so it dies the moment its purpose completes.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

export const VERIFY_TTL_MS = 24 * 60 * 60 * 1000; // 24h
export const RESET_TTL_MS = 60 * 60 * 1000; // 1h

export type TokenPurpose = "verify_email" | "reset_password" | "mfa_recovery";

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

function sign(sessionSecret: string, payload: string): string {
  return createHmac("sha256", sessionSecret).update(payload).digest("base64url");
}

/**
 * @param binding "unverified" for email verification (invalid once verified
 *   flips true) or the account's `updated` timestamp for password resets
 *   (invalid once the password changes).
 */
export function createEmailToken(
  sessionSecret: string,
  purpose: TokenPurpose,
  userId: string,
  ttlMs: number,
  binding: string,
): string {
  const expiresAt = Date.now() + ttlMs;
  const payload = [purpose, userId, String(expiresAt), binding].join("|");
  const signature = sign(sessionSecret, payload);
  return `${b64url(userId)}.${expiresAt}.${signature}`;
}

export function readEmailToken(
  sessionSecret: string,
  purpose: TokenPurpose,
  token: string,
  binding: string,
): { userId: string } | { error: "malformed" | "expired" | "invalid_signature" | "wrong_binding" } {
  const parts = token.split(".");
  if (parts.length !== 3) return { error: "malformed" };
  const userIdEncoded = parts[0]!;
  const expiresAt = Number(parts[1]);
  const signature = parts[2]!;
  if (!Number.isFinite(expiresAt)) return { error: "malformed" };

  let userId: string;
  try {
    userId = Buffer.from(userIdEncoded, "base64url").toString("utf8");
  } catch {
    return { error: "malformed" };
  }
  if (!userId) return { error: "malformed" };

  const expected = sign(sessionSecret, [purpose, userId, String(expiresAt), binding].join("|"));
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { error: "invalid_signature" };
  if (Date.now() > expiresAt) return { error: "expired" };
  // Binding is part of the signature input: a token created against a
  // different binding cannot verify.
  return { userId };
}

/** Cheap peek used to key rate limits before validating the token. */
export function peekTokenUserId(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const userId = Buffer.from(parts[0]!, "base64url").toString("utf8");
    return userId || null;
  } catch {
    return null;
  }
}
