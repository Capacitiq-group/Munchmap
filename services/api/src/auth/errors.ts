/** Fixed user-facing auth error codes and messages — ported from the portal. */

export type AuthErrorCode =
  | "invalid_input"
  | "not_configured"
  | "rate_limited"
  | "invalid_credentials"
  | "not_a_restaurant_account"
  | "email_not_verified"
  | "mfa_required"
  | "mfa_code_invalid"
  | "mfa_challenge_expired"
  | "mfa_already_setup"
  | "email_already_registered"
  | "email_verification_invalid"
  | "password_reset_invalid"
  | "no_restaurant_access"
  | "suspended"
  | "account_suspended"
  | "unexpected";

export const MESSAGES: Record<AuthErrorCode, string> = {
  invalid_input: "Please check the fields and try again.",
  not_configured: "This service isn't configured yet. Please try again later.",
  rate_limited: "Too many attempts. Please wait a bit and try again.",
  invalid_credentials: "That email or password isn't right.",
  not_a_restaurant_account: "This sign-in is for restaurant accounts.",
  email_not_verified: "Please confirm your email address first.",
  mfa_required: "Enter the code from your authenticator app.",
  mfa_code_invalid: "That code is not right. Codes change every 30 seconds, so try the newest one.",
  mfa_challenge_expired: "That code window has closed. Start again with your password.",
  mfa_already_setup: "An authenticator is already enrolled. Confirm your password to replace it.",
  email_already_registered: "That email already has an account.",
  email_verification_invalid: "That verification link has expired or was already used.",
  password_reset_invalid: "That reset link has expired or was already used.",
  no_restaurant_access: "Your account isn't linked to a restaurant yet.",
  suspended: "This restaurant account is suspended. Please contact support.",
  account_suspended: "This account has been suspended. Please contact support.",
  unexpected: "Something went wrong. Please try again.",
};

export class AuthError extends Error {
  constructor(public readonly code: AuthErrorCode, public readonly details?: Record<string, string>) {
    super(MESSAGES[code]);
  }
}
