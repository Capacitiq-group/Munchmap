/**
 * Simple in-memory sliding-window rate limiter for the PUBLIC collection
 * verification endpoint. Single-container memory only (same caveat as the
 * services/api limiter); needs a shared store to scale horizontally.
 */

const WINDOW_MS = 10 * 60 * 1000;
const MAX_HITS = 10;

const counters = new Map<string, number[]>();

export type LimiterDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

export function consumeCollectionAttempt(key: string, now: number = Date.now()): LimiterDecision {
  const recent = (counters.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_HITS) {
    const oldest = Math.min(...recent);
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((oldest + WINDOW_MS - now) / 1000)) };
  }
  counters.set(key, [...recent, now]);
  // Opportunistic sweep so the map cannot grow unbounded.
  if (counters.size > 1000) {
    for (const [k, hits] of counters) {
      const alive = hits.filter((t) => now - t < WINDOW_MS);
      if (alive.length === 0) counters.delete(k);
      else counters.set(k, alive);
    }
  }
  return { allowed: true };
}

export function _resetCollectionLimiter(): void {
  counters.clear();
}
