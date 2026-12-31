/** Shared env helpers for the PocketBase scripts. */

export const PB_URL = (process.env.PB_URL ?? "http://127.0.0.1:8099").replace(/\/$/, "");

export const SUPER = {
  identity: process.env.PB_SUPERUSER_EMAIL ?? "",
  password: process.env.PB_SUPERUSER_PASSWORD ?? "",
};

export function assertEnv(): void {
  if (!SUPER.identity || !SUPER.password) {
    console.error("Set PB_SUPERUSER_EMAIL and PB_SUPERUSER_PASSWORD (and optionally PB_URL).");
    process.exit(2);
  }
}
