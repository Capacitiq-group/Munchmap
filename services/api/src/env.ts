/**
 * Environment wiring for services/api and the TanStack Start server
 * functions that wrap it. Secrets are read at call time (never at module
 * scope) so builds never embed them.
 */

import type { PocketBaseEnv } from "@munchmap/types";

function req(name: string, minLength?: string): string {
  const value = process.env[name];
  if (!value) {
    throw new ConfigurationError(name);
  }
  if (minLength && value.length < Number(minLength)) {
    throw new ConfigurationError(name);
  }
  return value;
}

export class ConfigurationError extends Error {
  constructor(public readonly varName: string) {
    super(`missing or invalid environment variable: ${varName}`);
  }
}

export function getPocketbaseUrl(): string {
  return req("POCKETBASE_URL");
}

export function getBrowserPocketbaseUrl(): string {
  return process.env.VITE_POCKETBASE_URL || req("POCKETBASE_URL");
}

export function getSuperuserCredentials(): { email: string; password: string } {
  return {
    email: req("POCKETBASE_ADMIN_EMAIL"),
    password: req("POCKETBASE_ADMIN_PASSWORD"),
  };
}

export function getPocketbaseEnv(): PocketBaseEnv {
  return {
    browserUrl: getBrowserPocketbaseUrl(),
    serverUrl: getPocketbaseUrl(),
    superuserEmail: process.env.POCKETBASE_ADMIN_EMAIL,
    superuserPassword: process.env.POCKETBASE_ADMIN_PASSWORD,
  };
}

/** Encrypts the session cookie + signs email link tokens. >=32 chars. */
export function getSessionSecret(): string {
  return req("SESSION_SECRET", "32");
}

/** Encrypts TOTP secrets at rest. >=32 chars. */
export function getMfaEncryptionKey(): string {
  return req("MFA_ENCRYPTION_KEY", "32");
}

/**
 * Keyed-HMAC secret for payment-instrument fingerprints. Stored separately
 * from other secrets and rotatable via HMAC_FINGERPRINT_KEY_VERSION.
 */
export function getFingerprintHmacKey(): { key: string; version: number } {
  return {
    key: req("HMAC_FINGERPRINT_KEY"),
    version: Number(process.env.HMAC_FINGERPRINT_KEY_VERSION ?? "1"),
  };
}

export function getAppOrigin(): string {
  return process.env.PUBLIC_APP_URL ?? "http://localhost:3000";
}

export function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

export function getResendConfig(): { apiKey: string; fromEmail: string; fromName: string } {
  return {
    apiKey: process.env.RESEND_API_KEY ?? "",
    fromEmail: process.env.RESEND_FROM_EMAIL ?? "",
    fromName: process.env.RESEND_FROM_NAME ?? "MunchMap",
  };
}

export function getPaystackConfig(): { secretKey: string; baseUrl: string; mock: boolean } {
  const secretKey = process.env.PAYSTACK_SECRET_KEY ?? "";
  return {
    secretKey,
    baseUrl: process.env.PAYSTACK_BASE_URL ?? "https://api.paystack.co",
    // No live Paystack calls without an explicit opt-in env flag.
    mock: !secretKey || secretKey.startsWith("sk_test_mock") || process.env.PAYSTACK_MOCK === "1",
  };
}
