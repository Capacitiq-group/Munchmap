/**
 * TOTP enrolment storage — ported from the portal. Secrets are AES-256-GCM
 * encrypted with MFA_ENCRYPTION_KEY which lives only on the server, so a
 * database dump alone does not yield working secrets.
 */

import type PocketBase from "pocketbase";
import { PB_COLLECTIONS } from "@munchmap/types";
import { decryptSecret, encryptSecret } from "./crypto.server.js";
import { getMfaEncryptionKey } from "../env.js";

export interface MfaRecord {
  id: string;
  userId: string;
  active: boolean;
  confirmedAt: string | null;
}

export async function findMfa(pb: PocketBase, userId: string): Promise<MfaRecord | undefined> {
  try {
    const record = await pb
      .collection(PB_COLLECTIONS.restaurantMfa)
      .getFirstListItem(`user = "${userId}"`, { requestKey: null });
    return {
      id: record.id,
      userId,
      active: Boolean(record.active),
      confirmedAt: (record.confirmed_at as string) || null,
    };
  } catch {
    return undefined;
  }
}

export function isMfaEnabled(record: MfaRecord | undefined): boolean {
  return Boolean(record?.active);
}

export function readStoredSecret(record: MfaRecord & { secretEncrypted: string }): string {
  return decryptSecret(record.secretEncrypted, getMfaEncryptionKey());
}

export async function saveMfaSecret(
  pb: PocketBase,
  userId: string,
  plaintextSecret: string,
): Promise<{ replaced: boolean }> {
  const existing = await pb
    .collection(PB_COLLECTIONS.restaurantMfa)
    .getList(1, 1, { filter: `user = "${userId}"`, requestKey: null });
  const payload = {
    user: userId,
    secret_encrypted: encryptSecret(plaintextSecret, getMfaEncryptionKey()),
    active: true,
    confirmed_at: new Date().toISOString(),
  };
  if (existing.items.length > 0) {
    await pb.collection(PB_COLLECTIONS.restaurantMfa).update(existing.items[0]!.id, payload);
    return { replaced: true };
  }
  await pb.collection(PB_COLLECTIONS.restaurantMfa).create(payload);
  return { replaced: false };
}

export async function markMfaUsed(pb: PocketBase, recordId: string): Promise<void> {
  try {
    await pb.collection(PB_COLLECTIONS.restaurantMfa).update(recordId, {
      last_used_at: new Date().toISOString(),
    });
  } catch {
    // best-effort; never blocks sign-in
  }
}
