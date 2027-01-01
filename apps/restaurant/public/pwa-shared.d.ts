/**
 * Type declarations for public/pwa-shared.js so the vitest tests (and tsc)
 * can import the exact cache-rule module the service worker ships.
 */
export declare function isNeverCachePath(pathname: unknown): boolean;
export declare function shouldAttemptCache(
  request: { method?: string; url?: string; mode?: string } | null | undefined,
  origin?: string,
): boolean;
export declare function isNavigationRequest(
  request: { mode?: string } | null | undefined,
): boolean;
