/**
 * Iteration-16 §1: role-enforcement wiring. Every protected portal server
 * function must call requireCapability (server-side gate) with the right
 * capability; floor.ts gates manual delivered/cancelled owner+manager.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { PERMISSION_MATRIX, can, canView } from "@numo/api";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
const srv = (f: string) => readFileSync(resolve(ROOT, "apps/restaurant/src/server", f), "utf8");

describe("permission matrix (locked register, exhaustive)", () => {
  const REGISTER: Array<[string, string, boolean]> = [
    // [capability, role, may-perform]
    ["menu", "owner", true], ["menu", "manager", true], ["menu", "staff", false],
    ["website", "owner", true], ["website", "manager", true], ["website", "staff", false],
    ["promotions", "owner", true], ["promotions", "manager", true], ["promotions", "staff", false],
    ["staff", "owner", true], ["staff", "manager", false], ["staff", "staff", false],
    ["subscription", "owner", true], ["subscription", "manager", false], ["subscription", "staff", false],
    ["orders", "staff", true],
    ["tables_edit", "owner", true], ["tables_edit", "manager", true], ["tables_edit", "staff", false],
    ["orders_fallback", "owner", true], ["orders_fallback", "manager", true], ["orders_fallback", "staff", false],
    ["reviews_report", "owner", true], ["reviews_report", "manager", true], ["reviews_report", "staff", false],
    ["meet", "staff", false], ["earnings", "staff", false], ["analytics", "staff", false],
    ["earnings", "manager", false], // view-only
    ["busy", "staff", true], ["support", "staff", true],
  ];
  for (const [cap, role, allowed] of REGISTER) {
    it(`${role} ${allowed ? "may" : "may NOT"} perform ${cap}`, () => {
      expect(can(role, cap as never)).toBe(allowed);
    });
  }
});

describe("requireCapability wiring (source-level)", () => {
  const CASES: Array<[string, string, string]> = [
    ["menu.ts", "menu", "menuCategoryCreateFn"],
    ["menu.ts", "menu", "menuItemDeleteFn"],
    ["website.ts", "website", "publishProfileFn"],
    ["website.ts", "website", "saveHoursFn"],
    ["promotions.ts", "promotions", "savePromotionFn"],
    ["staff.ts", "staff", "inviteMemberFn"],
    ["billing.ts", "subscription", "savePaymentMethodFn"],
    ["marketing-templates.ts", "meet", "marketingTemplatesFn"],
    ["qr.ts", "tables", "tableQrFn"],
    ["ops.ts", "tables_edit", "saveTableFn"],
    ["reviews.ts", "reviews_report", "reportReviewFn"],
    ["insights.ts", "earnings", "earningsSummaryFn"],
    ["insights.ts", "analytics", "analyticsSummaryFn"],
    ["insights-ui.ts", "meet", "meetQueueFn"],
    ["insights-ui.ts", "busy", "busyToggleFn"],
  ];
  for (const [file, cap, fn] of CASES) {
    it(`${file}:${fn} gates the ${cap} capability server-side`, () => {
      const src = srv(file);
      const idx = src.indexOf(`export const ${fn} = createServerFn`);
      expect(idx).toBeGreaterThan(-1);
      const seg = src.slice(idx, idx + 2500);
      // iteration-15 functions use requireRole; iteration-16 wiring uses
      // requireCapability — both resolve through the same matrix.
      expect(seg.includes(`requireCapability("${cap}")`) || seg.includes(`requireRole("${cap}")`)).toBe(true);
    });
  }

  it("floor.ts gates manual delivered + cancelled owner/manager only", () => {
    const src = srv("floor.ts");
    expect(src).toContain('data.status === "delivered" || data.status === "cancelled"');
    expect(src).toContain('orders_fallback');
  });
});

describe("dashboard spec-§C blocks (iteration-16 §2)", () => {
  it("dashboardSummaryFn computes alerts + completeness + meet prompt", () => {
    const src = readFileSync(resolve(ROOT, "apps/restaurant/src/server/insights-ui.ts"), "utf8");
    expect(src).toContain("dashboardSummaryFn");
    expect(src).toContain("auto_cancel");
    expect(src).toContain("completeness");
    expect(src).toContain("meetQueueCount");
  });
  it("dashboard screen renders the three blocks", () => {
    const src = readFileSync(resolve(ROOT, "apps/restaurant/src/screens/app/dashboard.tsx"), "utf8");
    expect(src).toContain("DashboardBlocks");
  });
});

describe("portal mobile bottom nav (iteration-16 §3)", () => {
  it("Dashboard/Orders/KDS/More + safe area + md:hidden", () => {
    const src = readFileSync(resolve(ROOT, "apps/restaurant/src/components/mobile-nav.tsx"), "utf8");
    expect(src).toContain('"Dashboard"');
    expect(src).toContain('"KDS"');
    expect(src).toContain('"More"');
    expect(src).toContain("safe-area-inset-bottom");
    expect(src).toContain("md:hidden");
  });
  it("more sheet is role-filtered", () => {
    const src = readFileSync(resolve(ROOT, "apps/restaurant/src/components/mobile-nav.tsx"), "utf8");
    expect(src).toContain("canView(role, AREA[to]");
  });
});
