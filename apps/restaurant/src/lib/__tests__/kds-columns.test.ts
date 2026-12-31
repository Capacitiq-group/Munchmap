import { describe, expect, it } from "vitest";
import { KDS_COLUMNS, kdsCanAdvance, kdsColumnForStatus, kdsNextStatus } from "../kds-logic.js";

describe("KDS column mapping from ticket statuses", () => {
  it("exposes exactly the four board columns", () => {
    expect(KDS_COLUMNS.map((column) => column.id)).toEqual(["queued", "preparing", "ready", "served"]);
  });

  it("maps every live ticket status onto its column", () => {
    expect(kdsColumnForStatus("queued")).toBe("queued");
    expect(kdsColumnForStatus("preparing")).toBe("preparing");
    expect(kdsColumnForStatus("ready")).toBe("ready");
    expect(kdsColumnForStatus("served")).toBe("served");
  });

  it("keeps voided and unknown statuses off the board", () => {
    expect(kdsColumnForStatus("voided")).toBeNull();
    expect(kdsColumnForStatus("")).toBeNull();
    expect(kdsColumnForStatus("exploded")).toBeNull();
  });

  it("advances queued → preparing → ready → served", () => {
    expect(kdsNextStatus("queued")).toBe("preparing");
    expect(kdsNextStatus("preparing")).toBe("ready");
    expect(kdsNextStatus("ready")).toBe("served");
  });

  it("treats served, voided and unknown as terminal", () => {
    expect(kdsNextStatus("served")).toBeNull();
    expect(kdsNextStatus("voided")).toBeNull();
    expect(kdsNextStatus("exploded")).toBeNull();
    expect(kdsCanAdvance("queued")).toBe(true);
    expect(kdsCanAdvance("ready")).toBe(true);
    expect(kdsCanAdvance("served")).toBe(false);
    expect(kdsCanAdvance("voided")).toBe(false);
  });

  it("round-trips every board column: the column id is a valid advanceable status", () => {
    for (const column of KDS_COLUMNS) {
      // Every column except "served" must be reachable from its predecessor.
      if (column.id !== "queued" && column.id !== "served") {
        const previous = KDS_COLUMNS[KDS_COLUMNS.findIndex((c) => c.id === column.id) - 1]!;
        expect(kdsNextStatus(previous.id)).toBe(column.id);
      }
    }
  });
});
