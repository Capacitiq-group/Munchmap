/**
 * Restaurant-portal auth service — ported into the monorepo.
 *
 * Architecture (matches the portal):
 *  - The browser authenticates against PocketBase directly
 *    (`/api/collections/users/auth-with-password`); the PB token is held in an
 *    encrypted, http-only session cookie owned by the calling app.
 *  - This service runs server-side only. It uses a superuser client for
 *    registration writes, MFA secrets, login events and verification state —
 *    NEVER to decide whether a user is authorised.
 *  - MFA is mandatory for restaurant accounts: sign-in completes only after a
 *    verified TOTP code, and the PB token is released to the app's session
 *    only then (pending MFA state stays in the app's separate pending cookie).
 *
 * Fixed vs portal: password-reset flow is complete (reset route + token
 * binding to `updated`), securityOverview is wired, login-event enum matches
 * the schema, `restaurant_members` naming is consistent.
 */

import PocketBase, { type RecordModel } from "pocketbase";
import { PB_COLLECTIONS } from "@numo/types";
import type { RequestSignals } from "./request-signals.server.js";
import { AuthError, type AuthErrorCode } from "./errors.js";
import {
  loginSchema,
  registerSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  mfaSetupConfirmSchema,
  changePasswordSchema,
  mfaCodeSchema,
  fieldErrors,
} from "./validation.js";
import { consumeRateLimit, resetRateLimit } from "./rate-limit.server.js";
import {
  createEmailToken,
  readEmailToken,
  peekTokenUserId,
  VERIFY_TTL_MS,
  RESET_TTL_MS,
  type TokenPurpose,
} from "./tokens.server.js";
import { verifyTotpCode, createTotpSecret, buildTotpUri } from "./totp.server.js";
import {
  findMfa,
  isMfaEnabled,
  saveMfaSecret,
  markMfaUsed,
  readStoredSecret,
} from "./mfa.server.js";
import { isKnownDevice, recordSecurityEvent, listSecurityActivity } from "./login-events.server.js";
import { encryptSecret, decryptSecret, hashValue } from "./crypto.server.js";
import { getSessionSecret, getAppOrigin, getResendConfig, getMfaEncryptionKey } from "../env.js";
import { sendEmail, verificationEmail, passwordResetEmail, unfamiliarLoginEmail } from "../email/resend.js";

export interface AuthSessionUser {
  id: string;
  email: string;
  name: string;
  accountType: string;
  verified: boolean;
}

export interface AuthSessionRestaurant {
  id: string;
  name: string;
  status: string;
  slug: string;
  role: string;
}

export type PortalStatus =
  | "unauthenticated"
  | "mfa_required"
  | "unverified"
  | "mfa_setup_required"
  | "no_restaurant_access"
  | "suspended"
  | "active";

export interface PortalSessionState {
  status: PortalStatus;
  secondsLeft?: number;
  user?: AuthSessionUser;
  restaurant?: AuthSessionRestaurant;
  /** The signed-in member's restaurant role (iteration-15 permission matrix). */
  role?: "owner" | "manager" | "staff";
}

export interface MfaSetupStart {
  secret: string;
  handle: string;
  qrDataUrl: string;
  replacing: boolean;
}

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 140) || "restaurant"
  );
}

function generateShortCode(length = 5): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  let out = "";
  for (let i = 0; i < length; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)]!;
  }
  return out;
}

function toFailure(error: unknown): AuthError {
  if (error instanceof AuthError) return error;
  const message = String((error as { message?: string })?.message ?? "");
  if (message.includes("Failed to fetch") || message.includes("not configured")) {
    return new AuthError("not_configured");
  }
  const status = (error as { status?: number }).status;
  if (status === 400 || status === 401 || status === 403) return new AuthError("invalid_credentials");
  return new AuthError("unexpected");
}

async function sendResend(input: { to: string; subject: string; html: string; text?: string }): Promise<void> {
  const result = await sendEmail(getResendConfig(), input);
  if (!result.ok) {
    // Never leak email failure details to the caller.
    console.error(`[auth] email send failed: ${result.reason}`);
  }
}

export interface RegisterInput {
  name: string;
  restaurantName: string;
  email: string;
  password: string;
  passwordConfirm: string;
  referralCode?: string;
}

export async function register(
  pb: PocketBase,
  data: unknown,
  signals: RequestSignals,
): Promise<{ emailSent: boolean; email: string }> {
  const parsed = registerSchema.safeParse(data);
  if (!parsed.success) {
    throw new AuthError("invalid_input", fieldErrors(parsed.error));
  }
  const { name, restaurantName, email, password } = parsed.data;

  const limit = consumeRateLimit("register", [signals.ipHash, hashValue(getSessionSecret(), email)]);
  if (!limit.allowed) throw new AuthError("rate_limited");

  const existing = await pb
    .collection(PB_COLLECTIONS.users)
    .getList(1, 1, { filter: `email = "${email}"`, requestKey: null });
  if (existing.items.length > 0) throw new AuthError("email_already_registered");

  const user = await pb.collection(PB_COLLECTIONS.users).create({
    email,
    password,
    passwordConfirm: password,
    name,
    account_type: "restaurant",
    emailVisibility: false,
    verified: false,
  });

  const slug = `${slugify(restaurantName)}-${generateShortCode()}`;
  const restaurant = await pb.collection(PB_COLLECTIONS.restaurants).create({
    name: restaurantName,
    slug,
    status: "draft",
    // delivery_mode is required by schema; safe default until onboarding.
    delivery_mode: "collection",
  });
  await pb.collection(PB_COLLECTIONS.restaurantMembers).create({
    restaurant: restaurant.id,
    user: user.id,
    role: "owner",
    status: "active",
  });

  const token = createEmailToken(getSessionSecret(), "verify_email", user.id, VERIFY_TTL_MS, "unverified");
  const emailInput = verificationEmail(name, `${getAppOrigin()}/auth/verify-email?token=${encodeURIComponent(token)}`);
  await sendResend({ ...emailInput, to: email });

  return { emailSent: true, email };
}

export type LoginResult =
  | { next: "signed_in"; token: string; user: AuthSessionUser }
  | { next: "unverified"; token: string; user: AuthSessionUser }
  | { next: "mfa_required"; pendingToken: string; userId: string; email: string };

export async function login(
  pb: PocketBase,
  data: unknown,
  signals: RequestSignals,
): Promise<LoginResult> {
  const parsed = loginSchema.safeParse(data);
  if (!parsed.success) throw new AuthError("invalid_input", fieldErrors(parsed.error));
  const { email, password } = parsed.data;

  const secret = getSessionSecret();
  const limit = consumeRateLimit("login", [signals.ipHash, hashValue(secret, email)]);
  if (!limit.allowed) throw new AuthError("rate_limited");

  const userPb = new (pb.constructor as new (url: string) => PocketBase)(pb.baseUrl);
  userPb.autoCancellation(false);
  try {
    await userPb.collection(PB_COLLECTIONS.users).authWithPassword(email, password);
  } catch {
    // Record failed_sign_in (best effort) without revealing account existence.
    try {
      const found = await pb
        .collection(PB_COLLECTIONS.users)
        .getList(1, 1, { filter: `email = "${email}"`, requestKey: null });
      if (found.items[0]) {
        await recordSecurityEvent(pb, {
          userId: found.items[0].id,
          event: "failed_sign_in",
          deviceHash: signals.deviceHash,
          ipHash: signals.ipHash,
          deviceSummary: signals.deviceSummary,
          approximateLocation: signals.approximateLocation,
        });
      }
    } catch {
      // ignore
    }
    throw toFailure({ status: 401 });
  }

  const authUser = userPb.authStore.record;
  if (!authUser?.id) throw toFailure({ status: 401 });
  // Iteration-7 §4: suspended accounts cannot sign in (any account type).
  if (authUser.suspended === true) {
    throw new AuthError("account_suspended");
  }
  if (authUser.account_type !== "restaurant") {
    throw new AuthError("not_a_restaurant_account");
  }

  resetRateLimit("login", [signals.ipHash, hashValue(secret, email)]);

  const mfa = await findMfa(pb, authUser.id);
  if (isMfaEnabled(mfa)) {
    await recordSecurityEvent(pb, {
      userId: authUser.id,
      event: "mfa_challenge",
      deviceHash: signals.deviceHash,
      ipHash: signals.ipHash,
      deviceSummary: signals.deviceSummary,
      approximateLocation: signals.approximateLocation,
    });
    return {
      next: "mfa_required",
      pendingToken: userPb.authStore.token,
      userId: authUser.id,
      email: String(authUser.email),
    };
  }
  return finishSignIn(pb, userPb.authStore.token, authUser, signals);
}

async function finishSignIn(
  pb: PocketBase,
  token: string,
  authUser: RecordModel,
  signals: RequestSignals,
): Promise<LoginResult> {
  const hasHistory = await pb
    .collection(PB_COLLECTIONS.authLoginEvents)
    .getList(1, 1, { filter: `user = "${authUser.id}"`, requestKey: null })
    .then((r) => r.totalItems > 0)
    .catch(() => false);
  const knownDevice = await isKnownDevice(pb, authUser.id, signals.deviceHash);
  const unfamiliar = hasHistory && !knownDevice;
  await recordSecurityEvent(pb, {
    userId: authUser.id,
    event: "sign_in",
    deviceHash: signals.deviceHash,
    ipHash: signals.ipHash,
    deviceSummary: signals.deviceSummary,
    approximateLocation: signals.approximateLocation,
    unfamiliar,
  });
  if (unfamiliar) {
    await sendResend({
      to: String(authUser.email),
      ...unfamiliarLoginEmail(
        signals.deviceSummary,
        signals.approximateLocation,
        new Date().toISOString(),
        `${getAppOrigin()}/app/settings`,
      ),
    });
  }
  const user: AuthSessionUser = {
    id: authUser.id,
    email: String(authUser.email),
    name: String(authUser.name ?? ""),
    accountType: String(authUser.account_type ?? ""),
    verified: Boolean(authUser.verified),
  };
  return Boolean(authUser.verified)
    ? { next: "signed_in", token, user }
    : { next: "unverified", token, user };
}

export async function verifyMfaChallenge(
  pb: PocketBase,
  pendingToken: string,
  code: string,
  signals: RequestSignals,
): Promise<LoginResult> {
  const parsed = mfaCodeSchema.safeParse(code);
  if (!parsed.success) throw new AuthError("mfa_code_invalid");

  const userPb = new (pb.constructor as new (url: string) => PocketBase)(pb.baseUrl);
  userPb.autoCancellation(false);
  userPb.authStore.save(pendingToken, null);
  try {
    await userPb.collection(PB_COLLECTIONS.users).authRefresh();
  } catch {
    throw new AuthError("mfa_challenge_expired");
  }

  const secret = getSessionSecret();
  const limit = consumeRateLimit("mfa_verify", [signals.ipHash, hashValue(secret, userPb.authStore.record?.id ?? "")]);
  if (!limit.allowed) throw new AuthError("rate_limited");

  const mfa = await findMfa(pb, userPb.authStore.record!.id);
  if (!mfa || !mfa.active) throw new AuthError("mfa_challenge_expired");

  let record: Record<string, unknown>;
  try {
    record = await pb.collection(PB_COLLECTIONS.restaurantMfa).getOne(mfa.id, { requestKey: null });
  } catch {
    throw new AuthError("unexpected");
  }
  const ok = verifyTotpCode(
    readStoredSecret({
      ...mfa,
      secretEncrypted: String(record.secret_encrypted ?? ""),
    }),
    String(userPb.authStore.record!.email),
    parsed.data,
  );
  if (!ok) {
    await recordSecurityEvent(pb, {
      userId: userPb.authStore.record!.id,
      event: "mfa_failed",
      deviceHash: signals.deviceHash,
      ipHash: signals.ipHash,
      deviceSummary: signals.deviceSummary,
    });
    throw new AuthError("mfa_code_invalid");
  }
  await markMfaUsed(pb, mfa.id);
  resetRateLimit("mfa_verify", [signals.ipHash, hashValue(secret, userPb.authStore.record!.id)]);
  return finishSignIn(pb, pendingToken, userPb.authStore.record!, signals);
}

export async function startMfaSetup(
  pb: PocketBase,
  token: string,
  password?: string,
): Promise<MfaSetupStart> {
  const userPb = new (pb.constructor as new (url: string) => PocketBase)(pb.baseUrl);
  userPb.autoCancellation(false);
  userPb.authStore.save(token, null);
  try {
    await userPb.collection(PB_COLLECTIONS.users).authRefresh();
  } catch {
    throw new AuthError("invalid_credentials");
  }
  const user = userPb.authStore.record!;

  const mfa = await findMfa(pb, user.id);
  let replacing = false;
  if (mfa && mfa.active) {
    // Replacing an active enrolment requires the password (prevents a
    // session hijacker from moving MFA).
    if (!password) throw new AuthError("mfa_already_setup");
    try {
      await userPb.collection(PB_COLLECTIONS.users).authWithPassword(String(user.email), password);
    } catch {
      throw new AuthError("invalid_credentials");
    }
    replacing = true;
  }

  const secret = createTotpSecret();
  const handle = encryptSecret(secret, getMfaEncryptionKey());
  const QRCode = (await import("qrcode")).default;
  const qrDataUrl = await QRCode.toDataURL(buildTotpUri(secret, String(user.email)), {
    margin: 1,
    width: 240,
  });
  return { secret, handle, qrDataUrl, replacing };
}

export async function confirmMfaSetup(
  pb: PocketBase,
  token: string,
  data: unknown,
  signals: RequestSignals,
): Promise<{ replaced: boolean }> {
  const parsed = mfaSetupConfirmSchema.safeParse(data);
  if (!parsed.success) throw new AuthError("invalid_input", fieldErrors(parsed.error));

  const userPb = new (pb.constructor as new (url: string) => PocketBase)(pb.baseUrl);
  userPb.autoCancellation(false);
  userPb.authStore.save(token, null);
  try {
    await userPb.collection(PB_COLLECTIONS.users).authRefresh();
  } catch {
    throw new AuthError("invalid_credentials");
  }
  const user = userPb.authStore.record!;
  const secret = decryptSecret(parsed.data.handle, getMfaEncryptionKey());
  if (!verifyTotpCode(secret, String(user.email), parsed.data.code)) {
    throw new AuthError("mfa_code_invalid");
  }
  const result = await saveMfaSecret(pb, user.id, secret);
  await recordSecurityEvent(pb, {
    userId: user.id,
    event: result.replaced ? "mfa_replaced" : "mfa_enabled",
    deviceHash: signals.deviceHash,
    ipHash: signals.ipHash,
    deviceSummary: signals.deviceSummary,
  });
  resetRateLimit("mfa_verify", [signals.ipHash, hashValue(getSessionSecret(), user.id)]);
  return { replaced: result.replaced };
}

export async function verifyEmail(pb: PocketBase, token: string): Promise<{ verified: true }> {
  const peeked = peekTokenUserId(token);
  if (peeked) {
    const limit = consumeRateLimit("verification_resend", [hashValue(getSessionSecret(), peeked)]);
    if (!limit.allowed) throw new AuthError("rate_limited");
  }
  // Verification tokens bind to the literal "unverified" state: the signature
  // cannot validate against any other binding, and once the account is
  // verified the token is dead (portal semantics preserved).
  const result = readEmailToken(getSessionSecret(), "verify_email", token, "unverified");
  if ("error" in result) throw new AuthError("email_verification_invalid");
  const user = await pb.collection(PB_COLLECTIONS.users).getOne(result.userId, { requestKey: null });
  if (user.verified) throw new AuthError("email_verification_invalid");
  await pb.collection(PB_COLLECTIONS.users).update(user.id, { verified: true });
  return { verified: true };
}

export async function resendVerification(pb: PocketBase, email: string, signals: RequestSignals): Promise<void> {
  const limit = consumeRateLimit("verification_resend", [signals.ipHash, hashValue(getSessionSecret(), email)]);
  if (!limit.allowed) throw new AuthError("rate_limited");
  const found = await pb
    .collection(PB_COLLECTIONS.users)
    .getList(1, 1, { filter: `email = "${email}"`, requestKey: null });
  // Neutral response regardless of existence.
  if (found.items[0] && !found.items[0].verified) {
    const token = createEmailToken(getSessionSecret(), "verify_email", found.items[0].id, VERIFY_TTL_MS, "unverified");
    const input = verificationEmail(String(found.items[0].name ?? "there"), `${getAppOrigin()}/auth/verify-email?token=${encodeURIComponent(token)}`);
    await sendResend({ ...input, to: email });
  }
}

export async function requestPasswordReset(pb: PocketBase, data: unknown, signals: RequestSignals): Promise<void> {
  const parsed = forgotPasswordSchema.safeParse(data);
  if (!parsed.success) throw new AuthError("invalid_input", fieldErrors(parsed.error));
  const limit = consumeRateLimit("forgot_password", [signals.ipHash, hashValue(getSessionSecret(), parsed.data.email)]);
  if (!limit.allowed) throw new AuthError("rate_limited");
  const found = await pb
    .collection(PB_COLLECTIONS.users)
    .getList(1, 1, { filter: `email = "${parsed.data.email}"`, requestKey: null });
  if (found.items[0]) {
    const token = createEmailToken(
      getSessionSecret(),
      "reset_password",
      found.items[0].id,
      RESET_TTL_MS,
      String(found.items[0].updated),
    );
    const input = passwordResetEmail(`${getAppOrigin()}/auth/reset-password?token=${encodeURIComponent(token)}`);
    await sendResend({ ...input, to: parsed.data.email });
  }
}

export async function resetPassword(pb: PocketBase, data: unknown, signals: RequestSignals): Promise<void> {
  const parsed = resetPasswordSchema.safeParse(data);
  if (!parsed.success) throw new AuthError("invalid_input", fieldErrors(parsed.error));
  const limit = consumeRateLimit("password_reset", [signals.ipHash]);
  if (!limit.allowed) throw new AuthError("rate_limited");

  // Two-stage binding: the token was signed against the user's `updated`
  // timestamp, which we can only know after fetching the user — so we resolve
  // the user id via the token structure and validate the full signature with
  // the fetched binding.
  const userId = peekTokenUserId(parsed.data.token);
  if (!userId) throw new AuthError("password_reset_invalid");
  const user = await pb.collection(PB_COLLECTIONS.users).getOne(userId, { requestKey: null }).catch(() => null);
  if (!user) throw new AuthError("password_reset_invalid");
  const result = readEmailToken(getSessionSecret(), "reset_password", parsed.data.token, String(user.updated));
  if ("error" in result) throw new AuthError("password_reset_invalid");

  await pb.collection(PB_COLLECTIONS.users).update(user.id, { password: parsed.data.password, passwordConfirm: parsed.data.password });
  await recordSecurityEvent(pb, { userId: user.id, event: "password_reset", ipHash: signals.ipHash });
}

export async function changePassword(
  pb: PocketBase,
  token: string,
  data: unknown,
  signals: RequestSignals,
): Promise<void> {
  const parsed = changePasswordSchema.safeParse(data);
  if (!parsed.success) throw new AuthError("invalid_input", fieldErrors(parsed.error));
  const limit = consumeRateLimit("password_change", [signals.ipHash]);
  if (!limit.allowed) throw new AuthError("rate_limited");

  const userPb = new (pb.constructor as new (url: string) => PocketBase)(pb.baseUrl);
  userPb.autoCancellation(false);
  userPb.authStore.save(token, null);
  try {
    await userPb.collection(PB_COLLECTIONS.users).authRefresh();
  } catch {
    throw new AuthError("invalid_credentials");
  }
  const user = userPb.authStore.record!;
  try {
    await userPb.collection(PB_COLLECTIONS.users).authWithPassword(String(user.email), parsed.data.currentPassword);
  } catch {
    throw new AuthError("invalid_credentials");
  }
  await pb.collection(PB_COLLECTIONS.users).update(user.id, {
    password: parsed.data.newPassword,
    passwordConfirm: parsed.data.newPassword,
  });
}

export async function signOut(pb: PocketBase, token: string, userId: string | null): Promise<void> {
  if (userId) {
    await recordSecurityEvent(pb, { userId, event: "sign_out" }).catch(() => undefined);
  }
  void token;
}

export async function securityOverview(
  pb: PocketBase,
  token: string,
): Promise<{
  user: AuthSessionUser;
  mfaEnabled: boolean;
  mfaConfirmedAt: string | null;
  membership: { restaurant: AuthSessionRestaurant; role?: "owner" | "manager" | "staff" } | null;
  activity: Awaited<ReturnType<typeof listSecurityActivity>>;
}> {
  const userPb = new (pb.constructor as new (url: string) => PocketBase)(pb.baseUrl);
  userPb.autoCancellation(false);
  userPb.authStore.save(token, null);
  try {
    await userPb.collection(PB_COLLECTIONS.users).authRefresh();
  } catch {
    throw new AuthError("invalid_credentials");
  }
  const user = userPb.authStore.record!;
  const mfa = await findMfa(pb, user.id);
  const membership = await loadMembership(pb, user.id);
  return {
    user: {
      id: user.id,
      email: String(user.email),
      name: String(user.name ?? ""),
      accountType: String(user.account_type ?? ""),
      verified: Boolean(user.verified),
    },
    mfaEnabled: isMfaEnabled(mfa),
    mfaConfirmedAt: mfa?.confirmedAt ?? null,
    membership: membership ? { restaurant: membership.restaurant, role: membership.role } : null,
    activity: await listSecurityActivity(pb, user.id, 10),
  };
}

export async function loadMembership(
  pb: PocketBase,
  userId: string,
): Promise<{ restaurant: AuthSessionRestaurant; role?: "owner" | "manager" | "staff" } | null> {
  try {
    const record = await pb
      .collection(PB_COLLECTIONS.restaurantMembers)
      .getFirstListItem(`user = "${userId}"`, {
        expand: "restaurant",
        requestKey: null,
      });
    const restaurant = record.expand?.restaurant as Record<string, unknown> | undefined;
    if (!restaurant) return null;
    return {
      restaurant: {
        id: String(restaurant.id),
        name: String(restaurant.name),
        status: String(restaurant.status),
        slug: String(restaurant.slug),
        role: String(record.role),
      },
    };
  } catch {
    return null;
  }
}

/**
 * Full session pipeline for the restaurant portal (called by apps in their
 * root loader). Token lives in the app's encrypted cookie; this validates it
 * server-side and drives the portal status machine.
 */
export async function currentSession(pb: PocketBase, token: string | null): Promise<PortalSessionState> {
  if (!token) return { status: "unauthenticated" };
  const userPb = new (pb.constructor as new (url: string) => PocketBase)(pb.baseUrl);
  userPb.autoCancellation(false);
  userPb.authStore.save(token, null);
  try {
    await userPb.collection(PB_COLLECTIONS.users).authRefresh();
  } catch {
    return { status: "unauthenticated" };
  }
  const authUser = userPb.authStore.record!;
  if (authUser.account_type !== "restaurant") return { status: "unauthenticated" };

  const mfa = await findMfa(pb, authUser.id);
  const membership = await loadMembership(pb, authUser.id);
  const memberRole = membership?.role as "owner" | "manager" | "staff" | undefined;
  const user: AuthSessionUser = {
    id: authUser.id,
    email: String(authUser.email),
    name: String(authUser.name ?? ""),
    accountType: String(authUser.account_type ?? ""),
    verified: Boolean(authUser.verified),
  };
  if (!user.verified) return { status: "unverified", user };
  if (!isMfaEnabled(mfa)) return { status: "mfa_setup_required", user };
  if (!membership) return { status: "no_restaurant_access", user };
  if (membership.restaurant.status === "suspended") {
    return { status: "suspended", user, restaurant: membership.restaurant, role: memberRole };
  }
  return { status: "active", user, restaurant: membership.restaurant, role: memberRole };
}

export type { AuthErrorCode };

// ---------------------------------------------------------------------------
// MFA recovery (iteration-7 §5): a one-time emailed link disables MFA so the
// user can sign in and re-enroll (the portal status machine forces
// mfa_setup_required afterwards). Recovery binds to the account's `updated`
// timestamp like password resets and is single-use by binding semantics.
// ---------------------------------------------------------------------------

export const MFA_RECOVERY_TTL_MS = 60 * 60 * 1000; // 1 hour

export async function requestMfaRecovery(
  pb: PocketBase,
  email: string,
  signals: RequestSignals,
): Promise<{ sent: boolean; devToken?: string }> {
  const limit = consumeRateLimit("forgot_password", [signals.ipHash, hashValue(getSessionSecret(), email)]);
  if (!limit.allowed) throw new AuthError("rate_limited");
  const found = await pb
    .collection(PB_COLLECTIONS.users)
    .getList(1, 1, { filter: `email = "${email}"`, requestKey: null });
  // Neutral response regardless of existence.
  if (found.items[0]) {
    const mfa = await findMfa(pb, found.items[0].id);
    if (mfa && mfa.active) {
      const token = createEmailToken(
        getSessionSecret(),
        "mfa_recovery" as TokenPurpose,
        found.items[0].id,
        MFA_RECOVERY_TTL_MS,
        String(found.items[0].updated),
      );
      // Non-production: expose the token so tests/pilot runs can verify the
      // flow without email capture. NEVER in production.
      const devToken = process.env.NODE_ENV === "production" ? undefined : token;
      const result = await sendResend({
        to: email,
        subject: "Recover your NUMO MFA",
        html: `<p>We received a request to disable two-factor authentication on your NUMO account.</p><p><a href="${getAppOrigin()}/auth/mfa-recovery?token=${encodeURIComponent(token)}">Disable my authenticator</a></p><p>This link works for 1 hour and can be used once. If this wasn't you, ignore this email.</p>`,
        text: `Disable your NUMO authenticator: ${getAppOrigin()}/auth/mfa-recovery?token=${encodeURIComponent(token)} (valid 1 hour)`,
      });
      void result;
      return { sent: true, devToken };
    }
  }
  return { sent: false };
}

/**
 * Confirms an MFA recovery token: deactivates the enrolment row (kept for
 * audit) and records the security event. The user then signs in and is
 * forced through re-enrolment by the session machine.
 */
export async function confirmMfaRecovery(pb: PocketBase, token: string, signals: RequestSignals): Promise<{ recovered: true }> {
  const limit = consumeRateLimit("password_reset", [signals.ipHash]);
  if (!limit.allowed) throw new AuthError("rate_limited");
  const userId = peekTokenUserId(token);
  if (!userId) throw new AuthError("mfa_code_invalid");
  const user = await pb.collection(PB_COLLECTIONS.users).getOne(userId, { requestKey: null }).catch(() => null);
  if (!user) throw new AuthError("mfa_code_invalid");
  const result = readEmailToken(
    getSessionSecret(),
    "mfa_recovery" as TokenPurpose,
    token,
    String(user.updated),
  );
  if ("error" in result) throw new AuthError("mfa_code_invalid");
  const mfa = await findMfa(pb, userId);
  if (mfa) {
    await pb.collection(PB_COLLECTIONS.restaurantMfa).update(mfa.id, { active: false });
  }
  // Single-use semantics: bump the user's `updated` so this token's binding
  // is dead after the first successful confirm.
  await pb.collection(PB_COLLECTIONS.users).update(userId, { marketing_opt_in: Boolean(user.marketing_opt_in) });
  await recordSecurityEvent(pb, { userId, event: "mfa_failed", ipHash: signals.ipHash, deviceSummary: "MFA recovery link used" });
  return { recovered: true };
}

/** Admin-assisted reset: clears the enrolment, audited by the caller. */
export async function adminResetMfa(pb: PocketBase, userId: string): Promise<void> {
  const mfa = await findMfa(pb, userId);
  if (mfa) {
    await pb.collection(PB_COLLECTIONS.restaurantMfa).update(mfa.id, { active: false });
  }
}
