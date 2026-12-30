/**
 * In-memory sliding-window rate limits — ported from the portal.
 * Single-container memory only; needs a shared store if scaled horizontally.
 */

export type RateLimitAction =
  | "login"
  | "register"
  | "forgot_password"
  | "password_reset"
  | "password_change"
  | "verification_resend"
  | "mfa_verify"
  | "mfa_setup";

const LIMITS: Record<RateLimitAction, { max: number; windowMs: number }> = {
  login: { max: 10, windowMs: 10 * 60 * 1000 },
  register: { max: 5, windowMs: 60 * 60 * 1000 },
  forgot_password: { max: 5, windowMs: 30 * 60 * 1000 },
  password_reset: { max: 10, windowMs: 30 * 60 * 1000 },
  password_change: { max: 6, windowMs: 30 * 60 * 1000 },
  verification_resend: { max: 3, windowMs: 15 * 60 * 1000 },
  mfa_verify: { max: 8, windowMs: 5 * 60 * 1000 },
  mfa_setup: { max: 8, windowMs: 10 * 60 * 1000 },
};

const counters = new Map<string, number[]>();
let lastSweep = 0;

function sweep(now: number): void {
  const longest = Math.max(...Object.values(LIMITS).map((l) => l.windowMs));
  for (const [key, hits] of counters) {
    const alive = hits.filter((t) => now - t < longest);
    if (alive.length === 0) counters.delete(key);
    else counters.set(key, alive);
  }
  lastSweep = now;
}

export type RateLimitResult = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/** Records a hit against every key and decides whether the action may proceed. */
export function consumeRateLimit(
  action: RateLimitAction,
  keys: string[],
  now: number = Date.now(),
): RateLimitResult {
  if (now - lastSweep > 60_000) sweep(now);
  const limit = LIMITS[action];

  for (const key of keys) {
    const mapKey = `${action}:${key}`;
    const windowStart = now - limit.windowMs;
    const recent = (counters.get(mapKey) ?? []).filter((t) => t > windowStart);
    if (recent.length >= limit.max) {
      const oldest = Math.min(...recent);
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((oldest + limit.windowMs - now) / 1000)) };
    }
  }
  for (const key of keys) {
    const mapKey = `${action}:${key}`;
    counters.set(mapKey, [...(counters.get(mapKey) ?? []), now]);
  }
  return { allowed: true };
}

/** Clears counters after success so a passed attempt doesn't count against the next. */
export function resetRateLimit(action: RateLimitAction, keys: string[]): void {
  for (const key of keys) counters.delete(`${action}:${key}`);
}

/** Test helper. */
export function _resetAllRateLimits(): void {
  counters.clear();
}

export const RATE_LIMITS = LIMITS;
