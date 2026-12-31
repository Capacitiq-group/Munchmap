/** Empty-state component presence/structure (iteration 6 §B9). */
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@tanstack/react-router", async () => {
  const { createElement: h } = await import("react");
  return {
    Link: (props: { to?: string; children?: unknown; className?: string }) =>
      h("a", { href: typeof props.to === "string" ? props.to : "#", className: props.className }, props.children as never),
  };
});

import { EmptyState, EmptyFavourites, EmptyOrders, EmptyCredits, EmptyResults, EmptySupportRequests } from "../src/components/empty-state";

describe("EmptyState", () => {
  it("renders the illustration-lite block with title, copy and CTA", () => {
    const html = renderToStaticMarkup(
      createElement(EmptyState, {
        glyph: "♡",
        title: "No favourites yet",
        message: "Tap the heart to save.",
        action: { label: "Browse Discover", to: "/discover" },
      }),
    );
    expect(html).toContain('data-empty-state="No favourites yet"');
    expect(html).toContain("No favourites yet");
    expect(html).toContain("Tap the heart to save.");
    expect(html).toContain("Browse Discover");
    expect(html).toContain('href="/discover"');
  });

  it("renders without a CTA when none is given", () => {
    const html = renderToStaticMarkup(
      createElement(EmptyState, { glyph: "◆", title: "Nothing", message: "Come back later." }),
    );
    expect(html).toContain('data-empty-state="Nothing"');
    expect(html).not.toContain("href=");
  });

  it("ships per-surface wrappers for favourites, orders, credits, results and support", () => {
    for (const node of [
      createElement(EmptyFavourites),
      createElement(EmptyOrders),
      createElement(EmptyCredits),
      createElement(EmptyResults),
      createElement(EmptySupportRequests),
    ]) {
      const html = renderToStaticMarkup(node);
      expect(html).toContain("data-empty-state=");
      expect(html).toContain("href"); // every wrapper carries a call to action
    }
  });
});
