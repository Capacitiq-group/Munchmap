/**
 * Security audit trail + unfamiliar-login detection — ported from the portal.
 * All writes go through the superuser client; users can only read their own
 * history back through the app's server functions (collection rules are null).
 * Fixed vs portal: the `mfa_failed` event value now exists in the schema
 * select values (the portal had a schema/enum mismatch).
 */

import type PocketBase from "pocketbase";
import { PB_COLLECTIONS } from "@munchmap/types";

export type LoginEventType =
  | "sign_in"
  | "sign_out"
  | "mfa_challenge"
  | "mfa_enabled"
  | "mfa_replaced"
  | "mfa_failed"
  | "password_reset"
  | "failed_sign_in";

export interface SecurityActivityEntry {
  id: string;
  event: LoginEventType;
  deviceSummary: string;
  approximateLocation: string;
  unfamiliar: boolean;
  createdAt: string;
}

export async function isKnownDevice(pb: PocketBase, userId: string, deviceHash: string): Promise<boolean> {
  try {
    await pb
      .collection(PB_COLLECTIONS.authLoginEvents)
      .getFirstListItem(`user = "${userId}" && device_hash = "${deviceHash}"`, { requestKey: null });
    return true;
  } catch {
    return false;
  }
}

export async function recordSecurityEvent(
  pb: PocketBase,
  params: {
    userId: string;
    event: LoginEventType;
    deviceHash?: string;
    ipHash?: string;
    deviceSummary?: string;
    approximateLocation?: string;
    unfamiliar?: boolean;
  },
): Promise<void> {
  await pb.collection(PB_COLLECTIONS.authLoginEvents).create({
    user: params.userId,
    event: params.event,
    device_hash: params.deviceHash ?? "",
    ip_hash: params.ipHash ?? "",
    device_summary: params.deviceSummary ?? "",
    approximate_location: params.approximateLocation ?? "",
    unfamiliar: params.unfamiliar ?? false,
  });
}

export async function listSecurityActivity(
  pb: PocketBase,
  userId: string,
  limit = 10,
): Promise<SecurityActivityEntry[]> {
  const list = await pb
    .collection(PB_COLLECTIONS.authLoginEvents)
    .getList(1, limit, { filter: `user = "${userId}"`, sort: "-created", requestKey: null });
  return list.items.map((r) => ({
    id: r.id,
    event: r.event as LoginEventType,
    deviceSummary: String(r.device_summary ?? ""),
    approximateLocation: String(r.approximate_location ?? ""),
    unfamiliar: Boolean(r.unfamiliar),
    createdAt: String(r.created),
  }));
}
