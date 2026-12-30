/**
 * Server-only request-signal collection for auth flows (unfamiliar-login
 * detection, rate-limit keys). Maps TanStack Start's request headers onto the
 * @munchmap/api signal collector — raw IPs and user agents are never stored,
 * only salted hashes plus a human-readable summary.
 */

import { getRequestHeaders } from "@tanstack/react-start/server";
import { collectRequestSignals, type RequestSignals } from "@munchmap/api";

export function requestSignals(): RequestSignals {
  const headers = getRequestHeaders() as unknown as Record<string, string | undefined>;
  return collectRequestSignals({
    "user-agent": headers["user-agent"],
    "x-forwarded-for": headers["x-forwarded-for"],
    "cf-ipcountry": headers["cf-ipcountry"],
    "x-vercel-ip-country": headers["x-vercel-ip-country"],
  });
}
