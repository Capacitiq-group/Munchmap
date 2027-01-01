/**
 * Trading hours as OPERATIONAL data (iteration-4 Gap 4).
 *
 * - `operating_hours` (restaurant × day-of-week) + `special_hours` (date
 *   overrides) are the live sources; publish snapshots NEVER contain hours.
 * - `computeIsCurrentlyOpen` is pure and server-side; nothing stores it.
 * - Restaurants with NO hours configured are treated as open (a pilot
 *   restaurant that never set hours is not locked out) — documented.
 */

import { PB_COLLECTIONS } from "@numo/types";
import type PocketBase from "pocketbase";

export interface DayHours {
  dayOfWeek: number; // 0=Sunday … 6=Saturday
  openTime: string; // "HH:MM"
  closeTime: string; // "HH:MM"
  isClosed: boolean;
}

export interface SpecialDay {
  date: string; // "YYYY-MM-DD"
  status: "open" | "closed";
  openTime?: string;
  closeTime?: string;
  note?: string;
}

/** Parses "HH:MM" to minutes since midnight; returns null when invalid. */
export function parseTimeToMinutes(value: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const minutes = Number(m[1]) * 60 + Number(m[2]);
  return minutes >= 0 && minutes < 24 * 60 ? minutes : null;
}

/**
 * Pure open/closed computation at a given instant (defaults to real "now" in
 * Africa/Johannesburg — UTC+2, no DST). Special hours override regular hours
 * on their date. No hours rows at all → open (documented default).
 */
/** Iteration-11 §4.1: timezone offset from marketConfig (default UTC+2 for ZA). */
export function computeIsCurrentlyOpen(
  hours: DayHours[],
  specialDays: SpecialDay[],
  now: Date = new Date(),
  timezoneOffsetMinutes: number = 120,
): { open: boolean; source: "special_open" | "special_closed" | "regular" | "unconfigured"; reason: string } {
  const jhb = new Date(now.getTime() + timezoneOffsetMinutes * 60 * 1000);
  const dayOfWeek = jhb.getUTCDay();
  const minutesNow = jhb.getUTCHours() * 60 + jhb.getUTCMinutes();
  const todayIso = jhb.toISOString().slice(0, 10);

  const special = specialDays.find((s) => s.date === todayIso);
  if (special) {
    if (special.status === "closed") {
      return { open: false, source: "special_closed", reason: special.note || "closed today (special hours)" };
    }
    const openT = parseTimeToMinutes(special.openTime ?? "");
    const closeT = parseTimeToMinutes(special.closeTime ?? "");
    if (openT !== null && closeT !== null) {
      return {
        open: minutesNow >= openT && minutesNow < closeT,
        source: "special_open",
        reason: `special hours ${special.openTime}-${special.closeTime}`,
      };
    }
    // "open" special day without times → open all day
    return { open: true, source: "special_open", reason: "open all day (special)" };
  }

  if (hours.length === 0) {
    return { open: true, source: "unconfigured", reason: "no trading hours configured — ordering allowed" };
  }
  const today = hours.find((h) => h.dayOfWeek === dayOfWeek);
  if (!today || today.isClosed) {
    return { open: false, source: "regular", reason: "closed on this day of week" };
  }
  const openT = parseTimeToMinutes(today.openTime);
  const closeT = parseTimeToMinutes(today.closeTime);
  if (openT === null || closeT === null) {
    return { open: true, source: "unconfigured", reason: "malformed hours treated as open" };
  }
  // Overnight windows (close < open) wrap past midnight.
  const open = openT <= closeT
    ? minutesNow >= openT && minutesNow < closeT
    : minutesNow >= openT || minutesNow < closeT;
  return { open, source: "regular", reason: open ? "within trading hours" : "outside trading hours" };
}

export async function loadHours(pb: PocketBase, restaurantId: string): Promise<{ hours: DayHours[]; specialDays: SpecialDay[] }> {
  const [hoursRows, specialRows] = await Promise.all([
    pb.collection(PB_COLLECTIONS.operatingHours).getFullList({ filter: `restaurant = "${restaurantId}"`, requestKey: null }),
    pb.collection(PB_COLLECTIONS.specialHours).getFullList({ filter: `restaurant = "${restaurantId}"`, requestKey: null }),
  ]);
  return {
    hours: hoursRows.map((r) => ({
      dayOfWeek: Number(r.day_of_week),
      openTime: String(r.open_time),
      closeTime: String(r.close_time),
      isClosed: Boolean(r.is_closed),
    })),
    specialDays: specialRows.map((r) => ({
      date: String(r.date).slice(0, 10),
      status: r.status as "open" | "closed",
      openTime: r.open_time ? String(r.open_time) : undefined,
      closeTime: r.close_time ? String(r.close_time) : undefined,
      note: r.note ? String(r.note) : undefined,
    })),
  };
}

/**
 * Pre-start #4 (iteration 5): "no hours configured = open" is the pilot
 * default, but it must be VISIBLE. True when the restaurant has at least one
 * operating_hours row — onboarding surfaces a warning when false.
 */
export async function hasConfiguredHours(pb: PocketBase, restaurantId: string): Promise<boolean> {
  const rows = await pb
    .collection(PB_COLLECTIONS.operatingHours)
    .getList(1, 1, { filter: `restaurant = "${restaurantId}"`, requestKey: null });
  return rows.totalItems > 0;
}

export async function isCurrentlyOpen(pb: PocketBase, restaurantId: string, now: Date = new Date()): Promise<boolean> {
  const { hours, specialDays } = await loadHours(pb, restaurantId);
  return computeIsCurrentlyOpen(hours, specialDays, now).open;
}

/**
 * Upserts the 7-day week for a restaurant (used by the editor + migration).
 */
export async function saveOperatingHours(
  pb: PocketBase,
  restaurantId: string,
  days: DayHours[],
): Promise<void> {
  const existing = await pb
    .collection(PB_COLLECTIONS.operatingHours)
    .getFullList({ filter: `restaurant = "${restaurantId}"`, requestKey: null });
  for (const day of days) {
    const match = existing.find((r) => Number(r.day_of_week) === day.dayOfWeek);
    const payload = {
      restaurant: restaurantId,
      day_of_week: day.dayOfWeek,
      open_time: day.openTime,
      close_time: day.closeTime,
      is_closed: day.isClosed,
    };
    if (match) {
      await pb.collection(PB_COLLECTIONS.operatingHours).update(match.id, payload);
    } else {
      await pb.collection(PB_COLLECTIONS.operatingHours).create(payload);
    }
  }
}
