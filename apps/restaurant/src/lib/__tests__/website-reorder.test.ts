import { describe, expect, it } from "vitest";
import { SECTION_ORDER_BY_PRESET } from "@munchmap/types";
import {
  moveSectionDown,
  moveSectionUp,
  reorderBoundedSections,
  reorderSections,
} from "../website-logic.js";

const EDITORIAL = SECTION_ORDER_BY_PRESET.editorial;
const GALLERY = SECTION_ORDER_BY_PRESET.gallery;

describe("reorderSections", () => {
  it("is a pure permutation — same set, same length, no duplicates", () => {
    const result = reorderSections(EDITORIAL, 3, 0);
    expect(result).toHaveLength(EDITORIAL.length);
    expect(new Set(result)).toEqual(new Set(EDITORIAL));
  });

  it("moves an entry up and shifts the others down", () => {
    const result = reorderSections(["a", "b", "c"], 2, 0);
    expect(result).toEqual(["c", "a", "b"]);
  });

  it("moves an entry down", () => {
    const result = reorderSections(["a", "b", "c"], 0, 2);
    expect(result).toEqual(["b", "c", "a"]);
  });

  it("clamps out-of-range targets", () => {
    expect(reorderSections(["a", "b", "c"], 0, 99)).toEqual(["b", "c", "a"]);
    expect(reorderSections(["a", "b", "c"], 0, -5)).toEqual(["a", "b", "c"]);
    // from=99 clamps to the last index ("c"), which moves to the top.
    expect(reorderSections(["a", "b", "c"], 99, 0)).toEqual(["c", "a", "b"]);
  });

  it("never adds or removes entries", () => {
    const result = reorderSections(EDITORIAL, 1, 5);
    expect(result).toHaveLength(EDITORIAL.length);
    for (const section of EDITORIAL) expect(result).toContain(section);
  });
});

describe("reorderBoundedSections — preset set preserved", () => {
  it("keeps exactly the preset's section set after any move", () => {
    for (let from = 0; from < EDITORIAL.length; from++) {
      for (let to = 0; to < EDITORIAL.length; to++) {
        const result = reorderBoundedSections("editorial", EDITORIAL, from, to);
        expect(new Set(result)).toEqual(new Set(SECTION_ORDER_BY_PRESET.editorial));
        expect(result).toHaveLength(SECTION_ORDER_BY_PRESET.editorial.length);
      }
    }
  });

  it("preserves the set of a different preset too", () => {
    const result = reorderBoundedSections("gallery", GALLERY, 0, 5);
    expect(new Set(result)).toEqual(new Set(SECTION_ORDER_BY_PRESET.gallery));
  });

  it("cannot drop a section even if the caller tries (input mutated to fewer entries)", () => {
    const corrupted = EDITORIAL.slice(0, 5);
    const result = reorderBoundedSections("editorial", corrupted, 0, 2);
    // Falls back to the full preset default — removal is impossible.
    expect(new Set(result)).toEqual(new Set(EDITORIAL));
    expect(result).toHaveLength(EDITORIAL.length);
  });

  it("cannot inject a foreign section", () => {
    const injected = [...EDITORIAL, "story"] as typeof EDITORIAL;
    const result = reorderBoundedSections("editorial", injected, 0, 1);
    expect(new Set(result)).toEqual(new Set(EDITORIAL));
  });

  it("moveSectionUp / moveSectionDown respect bounds", () => {
    expect(moveSectionUp("editorial", EDITORIAL, 0)).toEqual(EDITORIAL);
    expect(moveSectionDown("editorial", EDITORIAL, EDITORIAL.length - 1)).toEqual(EDITORIAL);
    const oneDown = moveSectionDown("editorial", EDITORIAL, 0);
    expect(oneDown[0]).toBe(EDITORIAL[1]);
    expect(new Set(oneDown)).toEqual(new Set(EDITORIAL));
  });
});
