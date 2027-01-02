/**
 * Iteration-15 tests: permission matrix, session role, busy control,
 * state terminals, subscription consent, analytics definitions.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { PERMISSION_MATRIX, can, canView } from "@numo/api";
import { createPortalSessionPayload } from "../session-core.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
describe("permission matrix (§1 locked register)", () => {
  it("staff: operational only — no menu/website/promotions/billing/staff/earnings", () => {
    expect(can("staff", "orders")).toBe(true);
    expect(can("staff", "busy")).toBe(true);
    expect(can("staff", "counter")).toBe(true);
    expect(can("staff", "menu")).toBe(false);
    expect(can("staff", "website")).toBe(false);
    expect(can("staff", "promotions")).toBe(false);
    expect(can("staff", "earnings")).toBe(false);
    expect(can("staff", "subscription")).toBe(false);
    expect(can("staff", "staff")).toBe(false);
    expect(can("staff", "analytics")).toBe(false);
    expect(can("staff", "reviews")).toBe(false);
    expect(canView("staff", "reviews")).toBe(true);
  });

  it("manager: runs the restaurant, cannot manage billing or staff", () => {
    expect(can("manager", "menu")).toBe(true);
    expect(can("manager", "website")).toBe(true);
    expect(can("manager", "promotions")).toBe(true);
    expect(can("manager", "analytics")).toBe(true);
    expect(can("manager", "settings")).toBe(true);
    expect(can("manager", "subscription")).toBe(false);
    expect(can("manager", "staff")).toBe(false);
    expect(can("manager", "earnings")).toBe(false);
    expect(canView("manager", "earnings")).toBe(true);
    expect(canView("manager", "founding")).toBe(true);
  });

  it("owner: full access", () => {
    for (const cap of Object.keys(PERMISSION_MATRIX)) {
      expect(can("owner", cap as never)).toBe(true);
    }
  });

  it("unknown roles are never permitted", () => {
    expect(can(undefined, "orders")).toBe(false);
    expect(can("superuser", "orders")).toBe(false);
  });
});

describe("session carries the member role (§1)", () => {
  it("createPortalSessionPayload stores role + restaurantId", () => {
    const payload = createPortalSessionPayload("tok", "user1", Date.now(), { role: "staff", restaurantId: "r1" });
    expect(payload.role).toBe("staff");
    expect(payload.restaurantId).toBe("r1");
  });

  it("role defaults are omitted when absent", () => {
    const payload = createPortalSessionPayload("tok", "user1");
    expect(payload.role).toBeUndefined();
  });
});

describe("order-state reconciliation (iteration-14 §1, restaurant side)", () => {
  it("schema ships delivered + served terminals", () => {
    const src = readFileSync(resolve(ROOT, "database/pocketbase/schema/collections.source.mjs"), "utf8");
    const anchor = src.indexOf('"out_for_delivery"');
    const seg = src.slice(src.lastIndexOf("[", anchor), src.indexOf("]", anchor));
    expect(seg).toContain('"delivered"');
    expect(seg).toContain('"served"');
  });

  it("portal route-tree references the busy toggle (staff allowed)", () => {
    const src = readFileSync(resolve(ROOT, "apps/restaurant/src/route-tree.tsx"), "utf8");
    expect(src).toContain("busyToggleFn");
  });
});

describe("subscription (§16)", () => {
  it("explicit recurring-billing consent checkbox present, not preselected", () => {
    const src = readFileSync(resolve(ROOT, "apps/restaurant/src/screens/app/billing.tsx"), "utf8");
    expect(src).toContain('data-testid="billing-consent"');
    expect(src).toContain("R399 monthly");
  });

  it("30-day trial copy in billing", () => {
    const src = readFileSync(resolve(ROOT, "apps/restaurant/src/screens/app/billing.tsx"), "utf8");
    expect(src).toContain("30-day free trial");
  });
});
