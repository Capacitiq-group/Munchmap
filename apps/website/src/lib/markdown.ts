/**
 * Tiny markdown -> HTML renderer for the legal pages (docs/*.md).
 * Deliberately dependency-free and small: escapes ALL HTML first, then
 * supports headings, bold/italic/inline code, fenced code blocks, links,
 * unordered/ordered lists, simple pipe tables, blockquotes, hr and
 * paragraphs. Pure + unit-testable.
 *
 * This renders TRUSTED local repo docs only — but it still escapes first
 * so stray angle brackets can never inject markup.
 */

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);
}

function inline(raw: string): string {
  let out = escapeHtml(raw);
  // inline code first so its content is not further formatted
  out = out.replace(/`([^`]+)`/g, (_m, code: string) => `<code>${code}</code>`);
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  // [text](url) — only http(s), mailto and relative anchors survive
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, text: string, href: string) => {
    if (!/^(https?:\/\/|mailto:|#|\/)/i.test(href)) return text;
    return `<a href="${href}">${text}</a>`;
  });
  return out;
}

function renderTable(rows: string[]): string {
  const cells = rows.map((row) =>
    row
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((c) => c.trim()),
  );
  const [header, ...body] = cells;
  if (!header) return "";
  const th = header.map((c) => `<th>${inline(c)}</th>`).join("");
  const trs = body
    .map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`)
    .join("");
  return `<table><thead><tr>${th}</tr></thead><tbody>${trs}</tbody></table>`;
}

/** Renders the markdown source to an HTML fragment. */
export function renderMarkdown(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";

    // fenced code block
    if (/^```/.test(line.trim())) {
      const buf: string[] = [];
      i += 1;
      while (i < lines.length && !/^```/.test((lines[i] ?? "").trim())) {
        buf.push(lines[i] ?? "");
        i += 1;
      }
      i += 1; // closing fence
      out.push(`<pre><code>${escapeHtml(buf.join("\n"))}</code></pre>`);
      continue;
    }

    // horizontal rule
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      out.push("<hr>");
      i += 1;
      continue;
    }

    // table: a header row followed by a |---|---| separator
    if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? "")) {
      const rows: string[] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i] ?? "")) {
        rows.push((lines[i] ?? "").trim());
        i += 1;
      }
      out.push(renderTable(rows.filter((r) => !/^\|[\s:|-]+\|$/.test(r))));
      continue;
    }

    // heading
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      const level = heading[1]!.length;
      out.push(`<h${level}>${inline(heading[2] ?? "")}</h${level}>`);
      i += 1;
      continue;
    }

    // blockquote
    if (/^>\s?/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i] ?? "")) {
        buf.push((lines[i] ?? "").replace(/^>\s?/, ""));
        i += 1;
      }
      out.push(`<blockquote>${buf.map((b) => `<p>${inline(b)}</p>`).join("")}</blockquote>`);
      continue;
    }

    // unordered list
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i] ?? "")) {
        items.push(`<li>${inline((lines[i] ?? "").replace(/^\s*[-*]\s+/, ""))}</li>`);
        i += 1;
      }
      out.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    // ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i] ?? "")) {
        items.push(`<li>${inline((lines[i] ?? "").replace(/^\s*\d+\.\s+/, ""))}</li>`);
        i += 1;
      }
      out.push(`<ol>${items.join("")}</ol>`);
      continue;
    }

    // blank line
    if (line.trim() === "") {
      i += 1;
      continue;
    }

    // paragraph: consume consecutive plain lines
    const buf: string[] = [line.trim()];
    i += 1;
    while (
      i < lines.length &&
      (lines[i] ?? "").trim() !== "" &&
      !/^(#{1,4})\s|^\s*[-*]\s+|^\s*\d+\.\s+|^>|^\s*\||^```|^\s*(-{3,}|\*{3,})\s*$/.test(lines[i] ?? "")
    ) {
      buf.push((lines[i] ?? "").trim());
      i += 1;
    }
    out.push(`<p>${inline(buf.join(" "))}</p>`);
  }

  return out.join("\n");
}

export const DRAFT_BANNER_TEXT = "DRAFT — legal review pending";

/** "Last updated: 2027-01-01" -> "2027-01-01"; empty when absent. */
export function extractLastUpdated(markdown: string): string {
  const m = markdown.match(/[Ll]ast updated:\s*(\d{4}-\d{2}-\d{2})/);
  return m?.[1] ?? "";
}
