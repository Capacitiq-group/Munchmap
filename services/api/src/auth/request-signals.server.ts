/**
 * Device/IP signals for unfamiliar-login detection — ported from the portal.
 * Raw IPs and user agents are never stored: only salted hashes plus a
 * human-readable summary. Location is a hint from CDN headers, never proof.
 */

import type { PocketBaseEnv } from "@munchmap/types";
import { hashValue } from "./crypto.server.js";
import { getSessionSecret } from "../env.js";

export interface RequestSignals {
  deviceHash: string;
  ipHash: string;
  deviceSummary: string;
  approximateLocation: string;
}

export type HeaderLike = Record<string, string | undefined> | Headers;

function getHeader(headers: HeaderLike, name: string): string | undefined {
  if (headers instanceof Headers) return headers.get(name) ?? undefined;
  return headers[name] ?? headers[name.toLowerCase()];
}

function summariseUserAgent(ua: string): string {
  const browser = ua.includes("Edg/")
    ? "Edge"
    : ua.includes("OPR/")
      ? "Opera"
      : ua.includes("Chrome")
        ? "Chrome"
        : ua.includes("Firefox")
          ? "Firefox"
          : ua.includes("Safari")
            ? "Safari"
            : "Browser";
  const os = /Android/i.test(ua)
    ? "Android"
    : /iPhone|iPad|iOS/i.test(ua)
      ? "iOS"
      : /Windows/i.test(ua)
        ? "Windows"
        : /macOS|Mac OS/i.test(ua)
          ? "macOS"
          : /Linux/i.test(ua)
            ? "Linux"
            : "Unknown OS";
  return `${browser} on ${os}`;
}

export function collectRequestSignals(headers: HeaderLike): RequestSignals {
  const sessionSecret = getSessionSecret();
  const ua = getHeader(headers, "user-agent") ?? "";
  const deviceHash = hashValue(sessionSecret, `${summariseUserAgent(ua)}|${ua.slice(0, 200)}`);
  const ip = getHeader(headers, "x-forwarded-for")?.split(",")[0]?.trim() || undefined;
  const ipHash = hashValue(sessionSecret, ip ?? "unknown-ip");
  const country =
    getHeader(headers, "cf-ipcountry") ??
    getHeader(headers, "x-vercel-ip-country") ??
    undefined;
  const approximateLocation = country ? `Approximately ${country}` : "Location not known";
  return { deviceHash, ipHash, deviceSummary: summariseUserAgent(ua), approximateLocation };
}
