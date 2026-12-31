/**
 * Client-safe KDS board logic (iteration 3): column mapping from
 * kitchen_ticket statuses and the tap-to-advance target. Pure functions —
 * unit-tested in src/lib/__tests__.
 *
 * Kitchen ticket lifecycle (schema): queued → preparing → ready → served
 * (+ voided as a terminal side-state). Voided tickets never appear on the
 * board.
 */

export type KdsColumnId = "queued" | "preparing" | "ready" | "served";

export interface KdsColumnDef {
  id: KdsColumnId;
  label: string;
  accent: string;
}

export const KDS_COLUMNS: KdsColumnDef[] = [
  { id: "queued", label: "Queued", accent: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200" },
  { id: "preparing", label: "Preparing", accent: "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200" },
  { id: "ready", label: "Ready", accent: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200" },
  { id: "served", label: "Served", accent: "bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-300" },
];

const COLUMN_IDS: ReadonlySet<string> = new Set<string>(KDS_COLUMNS.map((c) => c.id));

/** Maps a kitchen_ticket status onto its board column; null when off-board (voided/unknown). */
export function kdsColumnForStatus(status: string): KdsColumnId | null {
  return COLUMN_IDS.has(status) ? (status as KdsColumnId) : null;
}

/** Next status when a ticket is tapped; null when the ticket is terminal. */
export function kdsNextStatus(status: string): string | null {
  switch (status) {
    case "queued":
      return "preparing";
    case "preparing":
      return "ready";
    case "ready":
      return "served";
    default:
      return null; // served / voided / unknown are terminal here
  }
}

/** True when the ticket can still be advanced from the board. */
export function kdsCanAdvance(status: string): boolean {
  return kdsNextStatus(status) !== null;
}
