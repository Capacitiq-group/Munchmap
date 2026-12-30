/**
 * Server-side environment wiring for the restaurant portal.
 *
 * Thin re-export of the @munchmap/api env helpers so app code has a single
 * import point. Secrets are read at call time (never at module scope) so
 * builds never embed them. Server-only: import from server code paths only.
 */

import {
  ConfigurationError,
  getAppOrigin,
  getBrowserPocketbaseUrl,
  getMfaEncryptionKey,
  getPocketbaseEnv,
  getPocketbaseUrl,
  getResendConfig,
  getSessionSecret,
  getSuperuserCredentials,
  isProduction,
} from "@munchmap/api";

export {
  ConfigurationError,
  getAppOrigin,
  getBrowserPocketbaseUrl,
  getMfaEncryptionKey,
  getPocketbaseEnv,
  getPocketbaseUrl,
  getResendConfig,
  getSessionSecret,
  getSuperuserCredentials,
  isProduction,
};

/** True when the minimum env for auth flows is present (PocketBase + secrets). */
export function isAuthEnvConfigured(): boolean {
  try {
    getPocketbaseEnv();
    getSessionSecret();
    getMfaEncryptionKey();
    return true;
  } catch {
    return false;
  }
}
