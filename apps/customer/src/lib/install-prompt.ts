/**
 * Install-prompt dismissal window (iteration-9, pure).
 *
 * The customer app shows an "Install MunchMap" banner on the
 * beforeinstallprompt event. A dismissal is remembered in localStorage for
 * 30 days (INSTALL_DISMISS_WINDOW_DAYS) so the banner nags at most monthly.
 * All helpers are pure / storage-injected so vitest can exercise the window
 * arithmetic without a browser.
 */

export const INSTALL_DISMISS_KEY = "mm_install_dismissed_at";
export const INSTALL_DISMISS_WINDOW_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface MinimalStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * Banner visibility given the last dismissal timestamp (or null when never
 * dismissed). Shows again once the 30-day window has elapsed.
 */
export function shouldShowInstallBanner(dismissedAtMs: number | null, nowMs: number): boolean {
  if (dismissedAtMs === null || !Number.isFinite(dismissedAtMs) || dismissedAtMs <= 0) return true;
  return nowMs - dismissedAtMs >= INSTALL_DISMISS_WINDOW_DAYS * DAY_MS;
}

/** Reads the dismissal timestamp; invalid storage contents read as "never". */
export function readInstallDismissal(storage: MinimalStorage | null): number | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(INSTALL_DISMISS_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

/** Records the dismissal at `nowMs` (best effort — storage may be blocked). */
export function dismissInstallBanner(storage: MinimalStorage | null, nowMs: number): void {
  if (!storage) return;
  try {
    storage.setItem(INSTALL_DISMISS_KEY, String(nowMs));
  } catch {
    // Private mode / quota errors: the banner simply shows again next visit.
  }
}
