/**
 * Staff auth state (client side).
 *
 * Token storage trade-off (documented, matching the customer app): the
 * PocketBase SDK keeps the auth token + record in localStorage so sessions
 * survive reloads. This accepts XSS token theft risk instead of a
 * server-side session cookie. The token is sent to every server function,
 * which re-verifies account_type === "staff" against PocketBase — so a
 * stolen customer token can never reach admin operations.
 */
import { useSyncExternalStore } from "react";
import type PocketBase from "pocketbase";
import type { AuthRecord } from "pocketbase";
import { getPb } from "./pocketbase";

type Listener = () => void;
const listeners = new Set<Listener>();

// The SDK's authStore.record getter re-parses localStorage on every access
// (a fresh object each time), so it can NEVER be returned directly from a
// React store snapshot — that triggers an infinite update loop (#185).
// Cache the record and refresh it only when the auth store notifies.
let cachedRecord: AuthRecord | null = null;

function refreshSnapshot(): void {
  cachedRecord = getPb().authStore.record;
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  refreshSnapshot();
  const off = getPb().authStore.onChange(() => {
    refreshSnapshot();
    listener();
  });
  return () => {
    listeners.delete(listener);
    off();
  };
}

function snapshot(): AuthRecord {
  return cachedRecord;
}

function getServerSnapshot(): null {
  return null;
}

export interface StaffUser {
  id: string;
  email: string;
  name: string;
  accountType: string;
}

export function toStaffUser(record: AuthRecord): StaffUser | null {
  if (!record || !record.id) return null;
  return {
    id: String(record.id),
    email: String(record.email ?? ""),
    name: String(record.name ?? ""),
    accountType: String(record.account_type ?? ""),
  };
}

export function useStaffAuth(): { user: StaffUser | null; pb: PocketBase } {
  const record = useSyncExternalStore(subscribe, snapshot, getServerSnapshot);
  return { user: toStaffUser(record), pb: getPb() };
}

export function currentStaffToken(): string | undefined {
  const pb = getPb();
  return pb.authStore.isValid ? pb.authStore.token : undefined;
}

export async function signInStaff(email: string, password: string) {
  return getPb().collection("users").authWithPassword(email, password);
}

export function signOut() {
  getPb().authStore.clear();
}
