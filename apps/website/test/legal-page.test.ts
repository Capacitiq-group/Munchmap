/** Legal page render: DRAFT banner, last-updated date, privacy alias, 404 body. */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LegalPage } from "../src/pages/legal";
import type { LegalDoc } from "../src/lib/legal-docs";

const doc: LegalDoc = {
  slug: "terms",
  title: "Terms of Service",
  html: "<h1>NUMO Terms of Service</h1><p>Body.</p>",
  lastUpdated: "2027-01-01",
  draftBanner: "DRAFT — legal review pending",
  found: true,
};

describe("LegalPage", () => {
  it("renders the visible DRAFT banner, last-updated date and privacy contact", () => {
    const html = renderToStaticMarkup(createElement(LegalPage, { doc }));
    expect(html).toContain('data-draft-banner="true"');
    expect(html).toContain("DRAFT — legal review pending");
    expect(html).toContain("Last updated 2027-01-01");
    expect(html).toContain("privacy@numo.co.za");
    expect(html).toContain("NUMO Terms of Service");
  });

  it("renders a friendly fallback body when the document cannot be read", () => {
    const missing: LegalDoc = { ...doc, found: false, html: "", lastUpdated: "" };
    const html = renderToStaticMarkup(createElement(LegalPage, { doc: missing }));
    expect(html).toContain("not available right now");
    expect(html).toContain("DRAFT — legal review pending");
  });
});
