/**
 * Customer auth state.
 *
 * Token storage trade-off (documented, matching the source system):
 * the PocketBase JS SDK persists the auth token + record in localStorage so
 * sessions survive reloads. localStorage is readable by any script on the
 * page, so this accepts XSS token theft in exchange for not needing a
 * server-side session cookie round-trip. No social login, no Google/
 * Apple Pay — explicitly out of scope at launch.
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

export interface CustomerUser {
  id: string;
  email: string;
  name: string;
  accountType: string;
}

export function toCustomerUser(record: AuthRecord): CustomerUser | null {
  if (!record || !record.id) return null;
  return {
    id: String(record.id),
    email: String(record.email ?? ""),
    name: String(record.name ?? ""),
    accountType: String(record.account_type ?? "customer"),
  };
}

/** React hook over the PocketBase auth store. */
export function useCustomerAuth(): { user: CustomerUser | null; pb: PocketBase } {
  const record = useSyncExternalStore(subscribe, snapshot, getServerSnapshot);
  return { user: toCustomerUser(record), pb: getPb() };
}

export function currentCustomerToken(): string | undefined {
  const pb = getPb();
  return pb.authStore.isValid ? pb.authStore.token : undefined;
}

export async function signIn(email: string, password: string) {
  return getPb().collection("users").authWithPassword(email, password);
}

export function signOut() {
  getPb().authStore.clear();
}
