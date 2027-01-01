/**
 * Sitemap + robots builders for the marketing site (pure, testable). Served
 * from the custom server entry (src/server.ts) BEFORE the router handler so
 * the responses are pure text/XML with no app shell.
 */

/** Indexable marketing routes, in crawl order. */
export const SITE_PATHS: string[] = [
  "/",
  "/for-restaurants",
  "/pricing",
  "/how-it-works",
  "/contact",
  "/waitlist",
  "/legal/terms",
  "/legal/privacy",
  "/legal/paia",
  "/legal/refund",
];

export function buildSitemapXml(origin: string, paths: string[] = SITE_PATHS): string {
  const base = origin.replace(/\/$/, "");
  const bodies = paths
    .map((p) => `  <url><loc>${escapeXml(canonical(base, p))}</loc><changefreq>weekly</changefreq></url>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${bodies}\n</urlset>\n`;
}

function canonical(base: string, path: string): string {
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

export function buildRobotsTxt(origin: string): string {
  const base = origin.replace(/\/$/, "");
  return [
    "User-agent: *",
    "Allow: /",
    "",
    `Sitemap: ${base}/sitemap.xml`,
    "",
  ].join("\n");
}

function escapeXml(value: string): string {
  return value.replace(/[<>&'"]/g, (c) =>
    ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c] ?? c,
  );
}
