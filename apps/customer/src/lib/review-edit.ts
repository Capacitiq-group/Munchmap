/**
 * Review EDIT window (iteration 6 §B1) — pure client-side helper.
 *
 * The server (services/api editOwnReview) is authoritative and throws
 * edit_window_passed after 24h; this mirror drives the UI state: the
 * "Edit review" button on a completed order is enabled for 24h after the
 * review's creation, then disabled with the honest "Editing window closed
 * (24h)" label. REVIEW_EDIT_WINDOW_MS is mirrored here because the client
 * bundle must not import the @munchmap/api barrel (node:crypto).
 */

/** Mirrors services/api REVIEW_EDIT_WINDOW_MS (24h). */
export const REVIEW_EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;

export type ReviewEditWindow =
  | { state: "editable"; hoursLeft: number }
  | { state: "expired" };

/**
 * Whether the edit window is still open for a review created at
 * `createdAtIso`. Exactly 24h after creation is already closed (the server
 * compares `Date.now() - created > WINDOW`, so > is outside).
 */
export function reviewEditWindow(createdAtIso: string, now: number = Date.now()): ReviewEditWindow {
  const created = new Date(createdAtIso).getTime();
  if (!Number.isFinite(created)) return { state: "expired" };
  const elapsed = now - created;
  if (elapsed > REVIEW_EDIT_WINDOW_MS) return { state: "expired" };
  const hoursLeft = Math.max(0, Math.ceil((REVIEW_EDIT_WINDOW_MS - elapsed) / (60 * 60 * 1000)));
  return { state: "editable", hoursLeft };
}

/** Button label for the current window state. */
export function reviewEditLabel(window: ReviewEditWindow): string {
  return window.state === "editable"
    ? "Edit review"
    : "Editing window closed (24h)";
}

export interface OwnReviewRow {
  id: string;
  orderId: string;
  restaurantId: string;
  rating: number;
  text: string;
  createdAt: string;
}
