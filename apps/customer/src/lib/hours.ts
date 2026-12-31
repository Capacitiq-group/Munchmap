/**
 * Trading-hours DISPLAY helper (iteration-4 Gap 4) — pure and client-safe.
 *
 * services/api computeIsCurrentlyOpen (server-side, superuser-backed) decides
 * open/closed from operating_hours + special_hours; the restaurant server
 * function runs it and ships the result. This module only formats:
 *  - the "Currently open / Closed" badge (grey when closed);
 *  - whether ordering CTAs are disabled ("Currently closed" note);
 *  - the 7-day rows + special-day overrides for the hours section.
 *
 * Restaurants with NO hours configured are treated as open by the service —
 * the badge then reads "Hours not set" with ordering left enabled.
 */

export interface HoursStatusLike {
  open: boolean;
  source: "special_open" | "special_closed" | "regular" | "unconfigured" | string;
  reason: string;
}

/** Mirrors services/api DayHours (server projects the rows verbatim). */
export interface HoursDayRow {
  dayOfWeek: number; // 0=Sunday … 6=Saturday
  openTime: string;
  closeTime: string;
  isClosed: boolean;
}

export interface SpecialDayRow {
  date: string; // "YYYY-MM-DD"
  status: "open" | "closed";
  openTime?: string;
  closeTime?: string;
  note?: string;
}

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

/** Day name for a day_of_week index (0=Sunday … 6=Saturday). */
export function dayName(dayOfWeek: number): string {
  return DAY_NAMES[((dayOfWeek % 7) + 7) % 7] ?? "";
}

function formatWindow(day: HoursDayRow): string {
  return `${day.openTime}–${day.closeTime}`;
}

export interface OpenBadge {
  label: string;
  /** True → grey badge (visually distinct closed state). */
  grey: boolean;
}

/**
 * The open/closed badge from a computeIsCurrentlyOpen-shaped result.
 * Unconfigured restaurants (no hours rows) show an honest "Hours not set"
 * badge instead of a fake open claim.
 */
export function openBadge(status: HoursStatusLike): OpenBadge {
  if (status.source === "unconfigured") {
    return { label: "Hours not set", grey: true };
  }
  return status.open ? { label: "Currently open", grey: false } : { label: "Closed", grey: true };
}

/** Ordering CTAs are disabled while the kitchen is closed. */
export function orderingDisabled(status: HoursStatusLike): boolean {
  return !status.open;
}

export interface HoursSectionRow {
  day: string;
  window: string;
  closed: boolean;
}

/**
 * One row per weekday (Sunday-first to match the 0-6 storage), plus any
 * special-day overrides rendered under the regular week.
 */
export function hoursRows(
  days: HoursDayRow[],
  specialDays: SpecialDayRow[],
): { regular: HoursSectionRow[]; special: HoursSectionRow[] } {
  const byDay = new Map(days.map((d) => [d.dayOfWeek, d]));
  const regular: HoursSectionRow[] = [0, 1, 2, 3, 4, 5, 6].map((dow) => {
    const day = byDay.get(dow);
    const name: string = DAY_NAMES[dow] ?? "";
    if (!day) return { day: name, window: "Not set", closed: false };
    if (day.isClosed) return { day: name, window: "Closed", closed: true };
    return { day: name, window: formatWindow(day), closed: false };
  });
  const special = [...specialDays]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((s) => ({
      day: s.date,
      window:
        s.status === "closed"
          ? `Closed${s.note ? ` — ${s.note}` : ""}`
          : s.openTime && s.closeTime
            ? `${s.openTime}–${s.closeTime}${s.note ? ` — ${s.note}` : ""}`
            : `Open all day${s.note ? ` — ${s.note}` : ""}`,
      closed: s.status === "closed",
    }));
  return { regular, special };
}
