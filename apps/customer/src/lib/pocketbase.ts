/**
 * Browser-side PocketBase client for the customer app.
 *
 * Public reads (restaurants, cuisines, menu) go straight to PocketBase —
 * the collection rules only ever expose the public projection to anonymous
 * customers. The auth token lives in the SDK's localStorage-backed
 * authStore (see lib/auth.ts for the trade-off this accepts).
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
