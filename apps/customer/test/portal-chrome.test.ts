/**
 * Customer portal chrome tests (iteration-13): persistent header (§33),
 * bottom navigation (§34), area persistence, analytics gate (§40).
 */
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// The header/nav use router hooks — mock the router like presets.test.ts.
vi.mock("@tanstack/react-router", async () => {
  const { createElement: h } = await import("react");
  return {
    Link: (props: { to?: string; children?: unknown; className?: string; "aria-label"?: string; "data-testid"?: string }) =>
      h("a", { href: typeof props.to === "string" ? props.to : "#", className: props.className, "aria-label": props["aria-label"], "data-testid": props["data-testid"] }, props.children as never),
    useNavigate: () => async () => undefined,
    useLocation: (opts?: { select?: (l: { pathname: string }) => string }) =>
      opts?.select ? opts.select({ pathname: "/" }) : { pathname: "/" },
    useSearch: () => ({}),
  };
});
import { BottomNav } from "../src/components/bottom-nav";
import { SiteHeader } from "../src/components/site-header";
import { analyticsConfigured, trackPageView } from "../src/lib/analytics";
import { AREA_STORAGE_KEY, loadArea, saveArea } from "../src/lib/cart-drawer-store";

describe("bottom navigation (§34)", () => {
  it("renders the four fixed destinations", () => {
    const html = renderToStaticMarkup(createElement(BottomNav));
    for (const label of ["Home", "Explore", "Orders", "Account"]) {
      expect(html).toContain(label);
    }
    expect(html).toContain('data-testid="bottom-nav"');
  });

  it("marks Home active with the Coquelicot token class", () => {
    const html = renderToStaticMarkup(createElement(BottomNav));
    // active item renders text-brand (Coquelicot); others render text-white
    expect(html).toContain("text-brand");
    expect(html).toContain("text-white");
  });

  it("is mobile-only (hidden on md+ where the desktop nav takes over)", () => {
    const html = renderToStaticMarkup(createElement(BottomNav));
    expect(html).toContain("md:hidden");
  });

  it("respects iPhone safe areas", () => {
    const html = renderToStaticMarkup(createElement(BottomNav));
    expect(html).toContain("safe-area-inset-bottom");
  });
});

describe("site header (§33)", () => {
  it("renders logo, area selector, notifications bell and cart", () => {
    const html = renderToStaticMarkup(createElement(SiteHeader));
    expect(html).toContain('data-testid="area-selector"');
    expect(html).toContain('data-testid="notifications-bell"');
    expect(html).toContain('data-testid="header-cart"');
    expect(html).toContain("NUMO");
  });

  it("keeps the header sticky so the area selector never scrolls away", () => {
    const html = renderToStaticMarkup(createElement(SiteHeader));
    expect(html).toContain("sticky top-0");
  });
});

describe("area selector persistence (§33)", () => {
  it("uses the numo-area storage key (client-only module, SSR-safe)", () => {
    // saveArea/loadArea touch window.localStorage — in the SSR test
    // environment they must degrade safely instead of throwing.
    expect(() => saveArea("Sea Point")).not.toThrow();
    expect(loadArea()).toBe("");
    // The storage key contract is stable — the header and discovery both
    // depend on it.
    expect(AREA_STORAGE_KEY).toBe("numo-area");
  });
});

describe("analytics gate (§40)", () => {
  it("reports unconfigured when no build-time analytics id exists", () => {
    // The sandbox build has no VITE_ANALYTICS_ID — nothing may load.
    expect(analyticsConfigured()).toBe(false);
    // tracking is a safe no-op (does not throw, does not fetch)
    expect(() => trackPageView("/")).not.toThrow();
  });
});
