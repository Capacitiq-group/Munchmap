/** Markdown renderer + the legal DRAFT banner contract (lib/markdown.ts). */
import { describe, expect, it } from "vitest";
import { DRAFT_BANNER_TEXT, escapeHtml, extractLastUpdated, renderMarkdown } from "../src/lib/markdown";
import { readLegalDoc } from "../src/lib/legal-docs";

describe("legal DRAFT banner", () => {
  it("carries the agreed banner text and extracts the last-updated date", () => {
    expect(DRAFT_BANNER_TEXT).toBe("DRAFT — legal review pending");
    expect(extractLastUpdated("Intro\nLast updated: 2027-01-01 · Contact")).toBe("2027-01-01");
    expect(extractLastUpdated("no date here")).toBe("");
  });

  it("renders every shipped policy doc with the banner + parsed date", () => {
    for (const slug of ["terms", "privacy", "paia", "refund"] as const) {
      const doc = readLegalDoc(slug);
      expect(doc.draftBanner).toBe(DRAFT_BANNER_TEXT);
      expect(doc.html).toContain("<h");
      expect(doc.html).not.toMatch(/<script/i);
    }
  });
});

describe("renderMarkdown", () => {
  it("renders headings, emphasis, links, lists and tables; escapes raw HTML", () => {
    const html = renderMarkdown(
      [
        "# Title",
        "",
        "Plain **bold**, *soft*, `code` and a [safe](https://ok.example) link.",
        "",
        "- one",
        "- two",
        "",
        "| A | B |",
        "| --- | --- |",
        "| 1 | 2 |",
        "",
        '<img src="x">',
      ].join("\n"),
    );
    expect(html).toContain("<h1>Title</h1>");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("<em>soft</em>");
    expect(html).toContain("<code>code</code>");
    expect(html).toContain('<a href="https://ok.example">safe</a>');
    expect(html).toContain("<ul><li>one</li><li>two</li></ul>");
    expect(html).toContain("<table>");
    expect(html).toContain("<th>A</th>");
    expect(html).toContain("<td>1</td>");
    // raw HTML never survives unescaped
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
    // javascript links are stripped to text
    const js = renderMarkdown("[x](javascript:alert(1))");
    expect(js).not.toContain("javascript:");
    expect(escapeHtml('a"b')).toContain("&quot;");
  });
});
