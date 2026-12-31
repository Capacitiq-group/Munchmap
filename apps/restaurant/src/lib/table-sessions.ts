/**
 * Table-session state helper (iteration 6) + the QR target-URL builder.
 *
 * Pure functions — unit-tested in src/lib/__tests__/table-sessions.test.ts.
 * The server functions in src/server/ops.ts re-validate every transition
 * against the live rows; this module is the shared vocabulary both sides use.
 */

/** UI states for a table's session. "none" = no session row exists yet. */
export type TableSessionState = "none" | "open" | "closed" | "expired";

export type TableSessionAction = "open" | "close";

export type TableSessionTransition =
  | { ok: true; next: TableSessionState }
  | { ok: false; code: "unknown_state" | "unknown_action" | "already_open" | "not_open" };

/**
 * The open/close state machine:
 *  - "open" is only legal from "none" (a fresh session), "closed" or
 *    "expired" (a new session row is created) — never from "open";
 *  - "close" is only legal from "open";
 *  - every transition returns the NEXT state — opening after a close means a
 *    NEW session row (status open, fresh opened_at), never a reopen.
 */
export function tableSessionTransition(
  state: TableSessionState,
  action: TableSessionAction,
): TableSessionTransition {
  switch (action) {
    case "open":
      if (state === "open") return { ok: false, code: "already_open" };
      if (state === "none" || state === "closed" || state === "expired") {
        return { ok: true, next: "open" };
      }
      return { ok: false, code: "unknown_state" };
    case "close":
      if (state === "open") return { ok: true, next: "closed" };
      if (state === "none" || state === "closed" || state === "expired") {
        return { ok: false, code: "not_open" };
      }
      return { ok: false, code: "unknown_state" };
    default:
      return { ok: false, code: "unknown_action" };
  }
}

/** True when a session row is live on the floor. */
export function isOpenSession(status: string): boolean {
  return status === "open";
}

/** Maps a stored table_sessions.status onto the helper's state vocabulary. */
export function sessionStateFromStatus(status: string | null | undefined): TableSessionState {
  if (status === "open" || status === "closed" || status === "expired") return status;
  return "none";
}

/**
 * Builds the QR target URL for a table: `<origin>/table/<tableId>`.
 * An empty origin yields the relative path (displayed as text + link in the
 * portal until the QR image is rendered). Table ids are PocketBase record
 * ids (15 chars, url-safe) — anything else is rejected so a malformed id
 * never lands on a printed card.
 */
export function tableUrl(origin: string, tableId: string): string {
  const trimmedId = tableId.trim();
  if (!/^[A-Za-z0-9_-]{8,}$/.test(trimmedId)) return "";
  const base = origin.trim().replace(/\/+$/, "");
  return `${base}/table/${trimmedId}`;
}
