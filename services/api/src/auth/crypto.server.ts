/**
 * Auth crypto primitives — ported from the restaurant portal.
 * AES-256-GCM for TOTP secrets at rest, salted hashes for rate-limit keys
 * and login-event fingerprints.
 */

import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";

export function encryptionKey(secret: string): Buffer {
  return createHash("sha256").update(secret).digest();
}

/** Format: "v1:" + base64(iv) + ":" + base64(authTag) + ":" + base64(ciphertext) */
export function encryptSecret(plaintext: string, keySecret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(keySecret), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${ciphertext.toString("base64")}`;
}

export function decryptSecret(payload: string, keySecret: string): string {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("invalid encrypted payload format");
  }
  const iv = Buffer.from(parts[1]!, "base64");
  const tag = Buffer.from(parts[2]!, "base64");
  const ciphertext = Buffer.from(parts[3]!, "base64");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(keySecret), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

/**
 * Salted SHA-256 (SESSION_SECRET + value). Used for rate-limit keys,
 * device_hash and ip_hash — never for passwords or payment instruments
 * (instruments use keyed HMAC-SHA256, see fingerprints.ts).
 */
export function hashValue(sessionSecret: string, value: string): string {
  return createHash("sha256").update(`${sessionSecret}:${value.toLowerCase()}`).digest("hex");
}

export function constantTimeEquals(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}
