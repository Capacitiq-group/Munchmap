import { describe, expect, it } from "vitest";
import {
  allergenDisclosureError,
  cleanAllergens,
  ALLERGEN_VALUES,
} from "../allergens.js";
import {
  hoursHasOpenDay,
  isValidTime,
  weeklyFromRows,
  weeklyToRows,
  defaultWeeklyHours,
} from "../website-logic.js";

describe("allergen disclosure validation (XOR: list allergens OR confirm none)", () => {
  it("accepts one or more disclosed allergens", () => {
    expect(allergenDisclosureError(["nuts"], false)).toBeNull();
    expect(allergenDisclosureError(["gluten", "dairy", "eggs"], false)).toBeNull();
  });

  it("accepts an explicit confirmed-none with no allergens", () => {
    expect(allergenDisclosureError([], true)).toBeNull();
  });

  it("rejects an item with NEITHER disclosure (inline error)", () => {
    const error = allergenDisclosureError([], false);
    expect(error).toBe("disclose allergens or confirm none");
  });

  it("rejects listing allergens AND confirming none at once", () => {
    expect(allergenDisclosureError(["sesame"], true)).toBeTruthy();
  });

  it("keeps exactly the 13 locked schema values", () => {
    expect(ALLERGEN_VALUES).toEqual([
      "gluten",
      "dairy",
      "eggs",
      "nuts",
      "peanuts",
      "soy",
      "fish",
      "shellfish",
      "sesame",
      "mustard",
      "sulphites",
      "lupin",
      "molluscs",
    ]);
  });

  it("drops unknown select values from raw record arrays", () => {
    expect(cleanAllergens(["nuts", "banana", 42, null])).toEqual(["nuts"]);
    expect(cleanAllergens("nuts")).toEqual([]);
    expect(cleanAllergens(undefined)).toEqual([]);
  });
});

describe("operating-hours row conversion (operational data → editor draft)", () => {
  it("maps day_of_week rows (0=Sunday) onto the WeeklyHours draft", () => {
    const weekly = weeklyFromRows([
      { dayOfWeek: 1, openTime: "08:00", closeTime: "16:00", isClosed: false },
      { dayOfWeek: 0, openTime: "10:00", closeTime: "14:00", isClosed: false },
      { dayOfWeek: 6, openTime: "", closeTime: "", isClosed: true },
    ]);
    expect(weekly.mon).toEqual({ open: "08:00", close: "16:00", closed: false });
    expect(weekly.sun).toEqual({ open: "10:00", close: "14:00", closed: false });
    expect(weekly.sat.closed).toBe(true);
    // Missing days fall back to closed defaults, never garbage.
    expect(weekly.tue).toEqual({ open: "09:00", close: "17:00", closed: true });
  });

  it("round-trips editor draft → 7 rows → draft", () => {
    const weekly = defaultWeeklyHours();
    weekly.fri = { open: "17:00", close: "23:00", closed: false };
    const rows = weeklyToRows(weekly);
    expect(rows).toHaveLength(7);
    expect(rows.map((r) => r.dayOfWeek).sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(rows.find((r) => r.dayOfWeek === 5)).toEqual({
      dayOfWeek: 5,
      openTime: "17:00",
      closeTime: "23:00",
      isClosed: false,
    });
    const back = weeklyFromRows(rows);
    expect(back.fri).toEqual(weekly.fri);
    expect(back.mon).toEqual(weekly.mon);
  });

  it("feeds the unchanged completeness gate (hasHours via hoursHasOpenDay)", () => {
    const closed = weeklyFromRows([]);
    expect(hoursHasOpenDay(closed)).toBe(false);
    const open = weeklyFromRows([{ dayOfWeek: 2, openTime: "09:00", closeTime: "17:00", isClosed: false }]);
    expect(hoursHasOpenDay(open)).toBe(true);
    // Malformed times on an "open" day do not count as trading hours.
    expect(isValidTime("9:0")).toBe(false);
    expect(hoursHasOpenDay(weeklyFromRows([{ dayOfWeek: 2, openTime: "9:0", closeTime: "17:00", isClosed: false }]))).toBe(false);
  });
});
