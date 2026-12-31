/**
 * SEO server handlers (iteration 3 §11): sitemap.xml + robots.txt.
 *
 * The sitemap emits ONLY indexable restaurant profiles — the gate is
 * computeCompleteness from @munchmap/api (status/name/logo/description/
 * >=1 photo/>=1 menu category with priced item/hours/location) — plus the
 * discover collections. robots.txt allows all and points at the sitemap.
 *
 * Served from the custom server entry (src/server.ts) BEFORE the router
 * handler, so the response is pure XML with no app shell.
 */
import { PB_COLLECTIONS } from "@munchmap/types";
import { computeRestaurantIndexation, superuserPb, fetchProjectedMenuItems } from "./browse.server";
import { CURATED_COLLECTIONS } from "../lib/collections";
import { appOrigin } from "../lib/app-origin";

export { appOrigin };

export async function renderSitemapXml(): Promise<string> {
  const origin = appOrigin();
  const urls: string[] = [`${origin}/`, `${origin}/discover`];

  const pb = await superuserPb().catch(() => null);
  if (pb) {
    const [restaurants, menuItems] = await Promise.all([
      pb.collection(PB_COLLECTIONS.restaurants).getFullList({
        filter: 'status = "active"',
        expand: "location",
        requestKey: null,
      }),
      fetchProjectedMenuItems(pb),
    ]);
    for (const record of restaurants) {
      const gate = await computeRestaurantIndexation(pb, record as unknown as Record<string, unknown>, menuItems);
      if (!gate.indexable) continue;
      const slug = String(record.slug ?? "");
      if (!slug) continue;
      urls.push(`${origin}/restaurants/${encodeURIComponent(slug)}`);
    }
  }

  for (const collection of CURATED_COLLECTIONS) {
    urls.push(`${origin}/discover/${collection.id}`);
  }

  const bodies = urls
    .map((u) => `  <url><loc>${escapeXml(u)}</loc><changefreq>daily</changefreq></url>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${bodies}\n</urlset>\n`;
}

function escapeXml(value: string): string {
  return value.replace(/[<>&'"]/g, (c) =>
    ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c] ?? c,
  );
}

export async function renderRobotsTxt(): Promise<string> {
  return [
    "User-agent: *",
    "Allow: /",
    "Disallow: /group/",
    "Disallow: /order-status",
    "Disallow: /account",
    "",
    `Sitemap: ${appOrigin()}/sitemap.xml`,
    "",
  ].join("\n");
}
