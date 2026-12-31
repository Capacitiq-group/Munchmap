import { describe, expect, it } from "vitest";
import {
  hoursRows,
  openBadge,
  orderingDisabled,
  type HoursStatusLike,
} from "../src/lib/hours";
import type { DayHours, SpecialDay } from "@munchmap/api";

/**
 * The badge/CTA/rows helpers run on computeIsCurrentlyOpen-shaped results
 * (the restaurant server function runs the services/api computation and
 * ships the verdict; this module only formats it).
 */

function status(partial: Partial<HoursStatusLike>): HoursStatusLike {
  return { open: true, source: "regular", reason: "within trading hours", ...partial };
}

describe("open/closed badge + ordering CTAs from computeIsCurrentlyOpen results", () => {
  it("shows the green open badge and leaves CTAs enabled when open", () => {
    const badge = openBadge(status({ open: true }));
    expect(badge.label).toBe("Currently open");
    expect(badge.grey).toBe(false);
    expect(orderingDisabled(status({ open: true }))).toBe(false);
  });

  it("shows the grey closed badge and disables ordering CTAs when closed", () => {
    for (const closed of [
      status({ open: false, source: "regular", reason: "outside trading hours" }),
      status({ open: false, source: "special_closed", reason: "public holiday" }),
    ]) {
      const badge = openBadge(closed);
      expect(badge.label).toBe("Closed");
      expect(badge.grey).toBe(true);
      expect(orderingDisabled(closed)).toBe(true);
    }
  });

  it("treats an unconfigured restaurant honestly (hours not set, ordering allowed)", () => {
    const unconfigured = status({ open: true, source: "unconfigured", reason: "no trading hours configured" });
    const badge = openBadge(unconfigured);
    expect(badge.label).toBe("Hours not set");
    expect(badge.grey).toBe(true);
    expect(orderingDisabled(unconfigured)).toBe(false);
  });
});

describe("hours section rows from services/api loadHours shapes", () => {
  const hours: DayHours[] = [
    { dayOfWeek: 1, openTime: "09:00", closeTime: "17:00", isClosed: false },
    { dayOfWeek: 0, openTime: "10:00", closeTime: "14:00", isClosed: false },
    { dayOfWeek: 2, openTime: "09:00", closeTime: "17:00", isClosed: true },
  ];
  const special: SpecialDay[] = [
    { date: "2026-12-25", status: "closed", note: "Christmas" },
    { date: "2026-12-24", status: "open", openTime: "10:00", closeTime: "22:00" },
  ];

  it("renders one row per weekday with Sunday first (day_of_week 0-6)", () => {
    const rows = hoursRows(hours, special).regular;
    expect(rows.map((r) => r.day)).toEqual([
      "Sunday",
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
    ]);
    expect(rows[0]!).toEqual({ day: "Sunday", window: "10:00–14:00", closed: false });
    expect(rows[2]!).toEqual({ day: "Tuesday", window: "Closed", closed: true });
    expect(rows[4]!).toEqual({ day: "Thursday", window: "Not set", closed: false });
    expect(rows).toHaveLength(7);
  });

  it("renders special-day overrides sorted by date", () => {
    const rows = hoursRows(hours, special).special;
    expect(rows.map((r) => r.day)).toEqual(["2026-12-24", "2026-12-25"]);
    expect(rows[0]!.window).toBe("10:00–22:00");
    expect(rows[1]!.window).toBe("Closed — Christmas");
    expect(rows[1]!.closed).toBe(true);
  });
});
