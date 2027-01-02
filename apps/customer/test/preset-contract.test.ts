/** Preset data contract (iteration 6 §A) + special-hours helpers (§B3). */
import { describe, expect, it } from "vitest";
import {
  resolveProfileDesign,
  stripMarkup,
  specialTodayRow,
  specialTodayMessage,
  presetRootClass,
  DEFAULT_PRESET,
} from "../src/lib/preset-contract";

describe("resolveProfileDesign", () => {
  it("defaults to editorial with the canonical section order", () => {
    const design = resolveProfileDesign(null);
    expect(design.layoutPreset).toBe(DEFAULT_PRESET);
    expect(design.sectionOrder.length).toBeGreaterThanOrEqual(10);
    expect(design.sectionOrder[0]).toBe("hero");
    expect(design.typographyPreset).toBe("classic");
  });

  it("falls back to editorial for an unknown preset value", () => {
    expect(resolveProfileDesign({ layout_preset: "neon" }).layoutPreset).toBe("editorial");
  });

  it("filters section_order to the preset's allowed sections, in canonical order", () => {
    const design = resolveProfileDesign({
      layout_preset: "menu_first",
      section_order: ["hero", "story", "menu_categories", "made_up_section"],
    });
    expect(design.layoutPreset).toBe("menu_first");
    expect(design.sectionOrder).toEqual(["hero", "story", "menu_categories"]); // canonical order, unknown sections dropped
  });

  it("accepts only safe hex brand tokens", () => {
    const design = resolveProfileDesign({ brand_tokens: { accent: "#FF4000", surface: "url(evil)" } });
    expect(design.brandTokens).toEqual({ accent: "#FF4000" });
  });

  it("strips the editor story markup", () => {
    expect(stripMarkup("<p>Fresh &amp; fast</p><div>since 2019</div>")).toBe("Fresh & fast since 2019");
  });
});

describe("special hours today", () => {
  const specialDays = [
    { date: "2026-12-24", status: "closed" as const, note: "Christmas Eve" },
    { date: "2026-12-31", status: "open" as const, openTime: "09:00", closeTime: "14:00", note: "public holiday" },
  ];

  it("finds today's row in Johannesburg (UTC+2, no DST)", () => {
    // 2026-12-31 08:30 UTC == 10:30 SAST — still the 31st in JHB.
    expect(specialTodayRow(specialDays, new Date("2026-12-31T08:30:00.000Z"))?.date).toBe("2026-12-31");
    // Late-night UTC can roll into the next JHB day — here it stays the 31st.
    expect(specialTodayRow(specialDays, new Date("2027-01-01T08:30:00.000Z"))).toBeNull();
  });

  it("formats closed / windowed / all-day messages", () => {
    expect(specialTodayMessage({ date: "2026-12-24", status: "closed", note: "public holiday" })).toBe(
      "Closed today — public holiday",
    );
    expect(specialTodayMessage(specialDays[1])).toBe("Open 09:00–14:00 today — public holiday");
    expect(specialTodayMessage({ date: "2026-12-25", status: "open" })).toBe("Open all day today");
    expect(specialTodayMessage(null)).toBeNull();
  });
});

describe("preset root classes", () => {
  it("maps each preset to its DOM hook", () => {
    expect(presetRootClass("editorial")).toBe("preset-editorial");
    expect(presetRootClass("menu_first")).toBe("preset-menu-first");
    expect(presetRootClass("gallery")).toBe("preset-gallery");
    expect(presetRootClass("contemporary")).toBe("preset-contemporary");
  });
});
