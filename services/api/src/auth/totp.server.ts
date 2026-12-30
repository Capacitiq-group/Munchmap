/**
 * TOTP MFA — ported from the portal (PocketBase has no authenticator-app
 * MFA, so verification happens here and the PB auth token is released only
 * after a verified code).
 */

import { TOTP, Secret } from "otpauth";

const ISSUER = "MunchMap";
const DIGITS = 6;
const PERIOD_SECONDS = 30;
const VALIDATION_WINDOW = 1; // accept previous/next step for clock drift

export function createTotpSecret(): string {
  return new Secret({ size: 20 }).base32;
}

export function buildTotpUri(secretBase32: string, accountLabel: string): string {
  const totp = new TOTP({
    issuer: ISSUER,
    label: accountLabel,
    algorithm: "SHA1",
    digits: DIGITS,
    period: PERIOD_SECONDS,
    secret: Secret.fromBase32(secretBase32),
  });
  return totp.toString();
}

export function verifyTotpCode(secretBase32: string, accountLabel: string, code: string): boolean {
  if (!/^[0-9]{6}$/.test(code)) return false;
  const totp = new TOTP({
    issuer: ISSUER,
    label: accountLabel,
    algorithm: "SHA1",
    digits: DIGITS,
    period: PERIOD_SECONDS,
    secret: Secret.fromBase32(secretBase32),
  });
  return totp.validate({ token: code, window: VALIDATION_WINDOW }) !== null;
}
