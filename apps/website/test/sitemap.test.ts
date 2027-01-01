/** Sitemap + robots builders (lib/sitemap.ts). */
import { describe, expect, it } from "vitest";
import { buildRobotsTxt, buildSitemapXml, SITE_PATHS } from "../src/lib/sitemap";

describe("buildSitemapXml", () => {
  it("emits an absolute <loc> for every marketing route under the origin", () => {
    const xml = buildSitemapXml("https://numo.co.za/");
    expect(SITE_PATHS).toContain("/");
    expect(SITE_PATHS).toContain("/for-restaurants");
    expect(SITE_PATHS).toContain("/pricing");
    expect(SITE_PATHS).toContain("/how-it-works");
    expect(SITE_PATHS).toContain("/contact");
    expect(SITE_PATHS).toContain("/waitlist");
    for (const path of SITE_PATHS) {
      expect(xml).toContain(`<loc>https://numo.co.za${path}</loc>`);
    }
    expect(xml).toContain('xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"');
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    // custom origins keep their path — never swallow the base
    expect(buildSitemapXml("https://x.example")).toContain("<loc>https://x.example/pricing</loc>");
  });

  it("escapes XML-hostile characters in the origin", () => {
    const xml = buildSitemapXml('https://weird&host<"x>');
    expect(xml).toContain("&amp;");
    expect(xml).toContain("&lt;");
    expect(xml).not.toContain('https://weird&host<"x>');
  });
});

describe("buildRobotsTxt", () => {
  it("allows all crawlers and points at the sitemap", () => {
    const txt = buildRobotsTxt("https://numo.co.za");
    expect(txt).toContain("User-agent: *");
    expect(txt).toContain("Allow: /");
    expect(txt).toContain("Sitemap: https://numo.co.za/sitemap.xml");
  });
});
