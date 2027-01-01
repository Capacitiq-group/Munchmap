/**
 * Salted ip hash for lead abuse protection (server-side only — node:crypto
 * lives here so the client form module never pulls it into the bundle).
 * Never store the raw IP: sha256(`${salt}:${ip}`), hex, truncated to 64.
 */
import { createHash } from "node:crypto";

export function hashIp(ip: string, salt: string): string {
  return createHash("sha256").update(`${salt}:${ip}`).digest("hex").slice(0, 64);
}
