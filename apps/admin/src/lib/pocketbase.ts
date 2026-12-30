/**
 * Browser-side PocketBase client for the admin (staff) app. Sign-in happens
 * client-side with authWithPassword; every privileged operation re-verifies
 * the account_type === "staff" SERVER-SIDE in the server function guard.
 */
import { createBrowserClient } from "@munchmap/types";

export function pocketbaseBrowserUrl(): string {
  return import.meta.env.VITE_POCKETBASE_URL ?? "http://127.0.0.1:8090";
}

let client: ReturnType<typeof createBrowserClient> | null = null;

export function getPb() {
  if (!client) {
    client = createBrowserClient(pocketbaseBrowserUrl());
  }
  return client;
}
