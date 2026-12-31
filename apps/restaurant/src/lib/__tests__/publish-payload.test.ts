import { describe, expect, it } from "vitest";
import { SECTION_ORDER_BY_PRESET } from "@munchmap/types";
import { buildPublishPayload, defaultWeeklyHours, hoursHasOpenDay } from "../website-logic.js";
import type { PublishPrecheckContext } from "../website-logic.js";

const OK_CTX: PublishPrecheckContext = {
  name: "The Grumpy Spoon",
  cuisinesCount: 2,
  hasLocation: true,
  hasContact: true,
  hasMenuWithPricedItems: true,
  orderingEnabled: true,
};

const OK_HOURS = (() => {
  const hours = defaultWeeklyHours();
  hours.mon = { open: "08:00", close: "16:00", closed: false };
  return hours;
})();

function okDraft() {
  return {
    layoutPreset: "editorial" as const,
    sectionOrder: [...SECTION_ORDER_BY_PRESET.editorial],
    brandTokens: { primaryToken: "munch-green" },
    typographyPreset: "classic",
    story: "Neighbourhood kitchen since 1994.",
    aiDisclosure: false,
    hours: OK_HOURS,
  };
}

describe("publish payload builder — mandatory-field client pre-check", () => {
  it("passes with a complete context and draft", () => {
    const { payload, errors } = buildPublishPayload(okDraft(), OK_CTX);
    expect(Object.keys(errors)).toHaveLength(0);
    expect(payload.layoutPreset).toBe("editorial");
    expect(payload.sectionOrder).toEqual(SECTION_ORDER_BY_PRESET.editorial);
    expect(hoursHasOpenDay(payload.hours)).toBe(true);
  });

  it("flags a missing/short name", () => {
    const { errors } = buildPublishPayload(okDraft(), { ...OK_CTX, name: "" });
    expect(errors.name).toBeTruthy();
    const { errors: shortErrors } = buildPublishPayload(okDraft(), { ...OK_CTX, name: "a" });
    expect(shortErrors.name).toBeTruthy();
  });

  it("flags zero cuisines", () => {
    const { errors } = buildPublishPayload(okDraft(), { ...OK_CTX, cuisinesCount: 0 });
    expect(errors.cuisines).toBeTruthy();
  });

  it("flags a missing location", () => {
    const { errors } = buildPublishPayload(okDraft(), { ...OK_CTX, hasLocation: false });
    expect(errors.location).toBeTruthy();
  });

  it("flags hours with no open day", () => {
    const { errors } = buildPublishPayload({ ...okDraft(), hours: null }, OK_CTX);
    expect(errors.hours).toBeTruthy();
    const allClosed = defaultWeeklyHours(); // every day closed:true
    const { errors: closedErrors } = buildPublishPayload({ ...okDraft(), hours: allClosed }, OK_CTX);
    expect(closedErrors.hours).toBeTruthy();
  });

  it("flags missing contact", () => {
    const { errors } = buildPublishPayload(okDraft(), { ...OK_CTX, hasContact: false });
    expect(errors.contact).toBeTruthy();
  });

  it("flags a menu without priced items while ordering is enabled", () => {
    const { errors } = buildPublishPayload(okDraft(), { ...OK_CTX, hasMenuWithPricedItems: false });
    expect(errors.menu).toBeTruthy();
  });

  it("does NOT require priced menu items when ordering is disabled", () => {
    const { errors } = buildPublishPayload(
      okDraft(),
      { ...OK_CTX, hasMenuWithPricedItems: false, orderingEnabled: false },
    );
    expect(errors.menu).toBeUndefined();
  });

  it("flags a section order that drifted from the preset (removal attempt)", () => {
    const draft = okDraft();
    draft.sectionOrder = SECTION_ORDER_BY_PRESET.editorial.slice(1) as typeof draft.sectionOrder;
    const { errors, payload } = buildPublishPayload(draft, OK_CTX);
    expect(errors.sectionOrder).toBeTruthy();
    // The payload heals to the full preset set — the server would reject otherwise.
    expect(payload.sectionOrder).toEqual(SECTION_ORDER_BY_PRESET.editorial);
  });

  it("flags a section order with duplicates", () => {
    const draft = okDraft();
    const preset = SECTION_ORDER_BY_PRESET.editorial;
    // 13 entries — same length as the preset — but "hero" appears twice and
    // "group_order_cta" is missing, so the SET no longer matches.
    draft.sectionOrder = [...preset.slice(0, preset.length - 1), preset[0]!] as typeof draft.sectionOrder;
    expect(draft.sectionOrder).toHaveLength(preset.length);
    const { errors } = buildPublishPayload(draft, OK_CTX);
    expect(errors.sectionOrder).toBeTruthy();
  });

  it("reports multiple field errors at once", () => {
    const { errors } = buildPublishPayload(
      { ...okDraft(), hours: null },
      { name: "", cuisinesCount: 0, hasLocation: false, hasContact: false, hasMenuWithPricedItems: false, orderingEnabled: true },
    );
    expect(Object.keys(errors).sort()).toEqual(["contact", "cuisines", "hours", "location", "menu", "name"]);
  });
});
