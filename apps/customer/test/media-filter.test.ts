import { describe, expect, it } from "vitest";
import { filterPublicMedia } from "@munchmap/api";
import { allergenDisplay } from "../src/lib/allergens";

describe("media moderation filter (hidden/removed excluded, reported visible)", () => {
  const assets = [
    { id: "live1", moderationStatus: "live" },
    { id: "reported1", moderationStatus: "reported" },
    { id: "hidden1", moderationStatus: "hidden" },
    { id: "removed1", moderationStatus: "removed" },
    { id: "unset1" },
  ];

  it("drops hidden and removed media from public payloads", () => {
    const visible = filterPublicMedia(assets);
    expect(visible.map((a) => a.id).sort()).toEqual(["live1", "reported1", "unset1"]);
  });

  it("keeps reported-status media normally visible", () => {
    const visible = filterPublicMedia(assets);
    expect(visible.find((a) => a.id === "reported1")).toBeDefined();
  });

  it("treats a missing moderation_status as live", () => {
    const visible = filterPublicMedia(assets);
    expect(visible.find((a) => a.id === "unset1")).toBeDefined();
  });

  it("keeps every other field intact on the survivors", () => {
    const visible = filterPublicMedia([
      { id: "g1", moderationStatus: "live", kind: "gallery", altText: "Front counter" },
    ]);
    expect(visible[0]).toEqual({ id: "g1", moderationStatus: "live", kind: "gallery", altText: "Front counter" });
  });
});

describe("allergen disclosure display (chips / no-allergens / undisclosed)", () => {
  it("renders one chip per disclosed allergen from the locked list", () => {
    const display = allergenDisplay({ allergens: ["gluten", "dairy"], allergenConfirmedNone: false });
    expect(display.kind).toBe("list");
    if (display.kind === "list") {
      expect(display.labels).toEqual(["Gluten", "Dairy"]);
    }
  });

  it("drops values outside the locked 13-item select", () => {
    const display = allergenDisplay({ allergens: ["nuts", "<script>"], allergenConfirmedNone: false });
    if (display.kind === "list") expect(display.values).toEqual(["nuts"]);
    else expect.fail("expected list");
  });

  it("shows the single No-allergens chip only when confirmed", () => {
    expect(allergenDisplay({ allergens: [], allergenConfirmedNone: true }).kind).toBe("none");
    expect(allergenDisplay({ allergens: ["fish"], allergenConfirmedNone: true }).kind).toBe("list");
  });

  it("renders nothing for undisclosed items (no claim either way)", () => {
    expect(allergenDisplay({ allergens: [], allergenConfirmedNone: false }).kind).toBe("undisclosed");
    expect(allergenDisplay({}).kind).toBe("undisclosed");
    expect(allergenDisplay({ allergens: "nuts", allergenConfirmedNone: true }).kind).toBe("none");
  });
});
