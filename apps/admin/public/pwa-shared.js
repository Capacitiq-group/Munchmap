/**
 * Cache rules shared between the service worker (sw.js imports this module)
 * and the app's vitest suite (which imports the exact file the SW ships, so
 * tests can never drift from the shipping rules).
 *
 * Rules (iteration-9):
 *  - API responses are NEVER cached: anything under /api/ (explicit HTTP
 *    APIs) and /_serverFn/ (TanStack Start server-function endpoints — all
 *    dynamic, often authenticated).
 *  - Only same-origin GETs are ever cacheable; cross-origin traffic (e.g.
 *    the PocketBase SDK hitting VITE_POCKETBASE_URL) and non-GETs are left
 *    untouched.
 *  - HTML navigations are handled separately by sw.js (network-first with an
 *    offline fallback, never written to the cache) because pages are SSR'd
 *    and session-aware.
 */

const NEVER_CACHE_PREFIXES = ["/api/", "/_serverFn/"];

/** True when the path must always go to the network, never the cache. */
export function isNeverCachePath(pathname) {
  const path = String(pathname ?? "/");
  return NEVER_CACHE_PREFIXES.some((prefix) => path === prefix || path.startsWith(prefix));
}

/**
 * Decides whether a request is eligible for runtime caching at all.
 * Returns false for non-GETs, cross-origin requests and the never-cache
 * paths above. `origin` comes from the caller (the service worker passes
 * self.location.origin; tests pass a fixed origin) so this stays a pure
 * helper with no DOM/worker globals.
 * sw.js additionally treats navigations specially.
 */
export function shouldAttemptCache(request, origin) {
  if (!request || typeof request !== "object") return false;
  if (request.method !== "GET") return false;
  if (typeof request.url !== "string") return false;
  const url = new URL(request.url);
  if (origin && url.origin !== origin) return false;
  return !isNeverCachePath(url.pathname);
}

/** True for top-level/document navigations (handled with offline fallback). */
export function isNavigationRequest(request) {
  return Boolean(request && request.mode === "navigate");
}
