/**
 * PocketBase file URL helper (server-side). Mirrors the customer app's
 * absoluteFileUrl against the server-visible PocketBase origin.
 */
import { getPocketbaseEnv } from "@numo/api";

export function absoluteFileUrl(collection: string, recordId: string, filename: string): string {
  if (!filename) return "";
  if (/^https?:\/\//i.test(filename)) return filename;
  const base = getPocketbaseEnv().serverUrl.replace(/\/$/, "");
  return `${base}/api/files/${collection}/${recordId}/${filename}`;
}
