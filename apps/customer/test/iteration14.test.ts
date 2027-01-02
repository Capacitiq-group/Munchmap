/**
 * Iteration-14 tests: state reconciliation, trial config, logo rule,
 * new destination routing contracts.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
import { REVIEWABLE_STATUSES } from "@numo/api";

describe("order-state reconciliation (§1)", () => {
  it("schema adds delivered + served to the canonical enum", () => {
    const src = readFileSync(resolve(ROOT, "database/pocketbase/schema/collections.source.mjs"), "utf8");
    const anchor = src.indexOf('"out_for_delivery"');
    expect(anchor).toBeGreaterThan(0);
    // the orders status enum is the bracketed list containing out_for_delivery
    const start = src.lastIndexOf("[", anchor);
    const end = src.indexOf("]", anchor);
    const values = src.slice(start + 1, end).split(",").map((s) => s.trim().replace(/"/g, ""));
    expect(values).toContain("delivered");
    expect(values).toContain("served");
    expect(values).toContain("collected");
    // legacy alias retained — history never rewritten
    expect(values).toContain("completed");
  });

  it("reviews accept served orders as reviewable", () => {
    expect(REVIEWABLE_STATUSES).toContain("served");
    expect(REVIEWABLE_STATUSES).toContain("delivered");
    expect(REVIEWABLE_STATUSES).toContain("collected");
  });
});

describe("trial + founding config (§3)", () => {
  it("market_config ships a 30-day trial and 7-day grace", () => {
    const src = readFileSync(resolve(ROOT, "packages/fees/src/market-config.ts"), "utf8");
    expect(src).toContain("trial_days: 30");
    expect(src).toContain("grace_days: 7");
    expect(src).not.toContain("trial_days: 14");
  });

  it("website copy no longer claims a 14-day trial", () => {
    for (const f of ["apps/website/src/pages/pricing.tsx", "apps/website/src/pages/how-it-works.tsx", "apps/website/src/pages/for-restaurants.tsx"]) {
      const src = readFileSync(resolve(ROOT, f), "utf8");
      expect(src).not.toMatch(/14-day/);
      expect(src).toMatch(/30-day/);
    }
  });

  it("for-restaurants repositions Founding 30 (not '30 days free')", () => {
    const src = readFileSync(resolve(ROOT, "apps/website/src/pages/for-restaurants.tsx"), "utf8");
    expect(src).toContain("Founding 30");
    expect(src).toContain("12-month price lock");
    expect(src).not.toMatch(/30 days free/i);
  });
});

describe("logo on Penn Blue (§3)", () => {
  it("customer header + listing header wrap the logo in navy, not Coquelicot", () => {
    for (const f of ["apps/customer/src/components/site-header.tsx", "apps/customer/src/components/listing-header.tsx"]) {
      const src = readFileSync(resolve(ROOT, f), "utf8");
      expect(src).toContain("bg-brand-dark p-1");
      expect(src).not.toMatch(/bg-brand p-1/);
    }
  });
});

describe("new destination routes registered (§2)", () => {
  it("messages / support-requests / password / security / vouchers / my-reviews / verify-email routes exist", () => {
    const src = readFileSync(resolve(ROOT, "apps/customer/src/app/routes.tsx"), "utf8");
    for (const path of [
      'path: "/messages"',
      'path: "/messages/$id"',
      'path: "/support-requests"',
      'path: "/support-requests/$id"',
      'path: "/forgot-password"',
      'path: "/reset-password"',
      'path: "/account/security"',
      'path: "/vouchers"',
      'path: "/my-reviews"',
      'path: "/verify-email"',
      'path: "/notifications"',
    ]) {
      expect(src).toContain(path);
    }
  });

  it("SW update prompt is mounted", () => {
    const routes = readFileSync(resolve(ROOT, "apps/customer/src/app/routes.tsx"), "utf8");
    const pwa = readFileSync(resolve(ROOT, "apps/customer/src/components/pwa-boot.tsx"), "utf8");
    expect(routes).toContain("UpdatePrompt");
    expect(pwa).toContain("New version available");
  });
});
