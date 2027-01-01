/**
 * Pure SEO builders for the marketing site: canonical URLs, per-page head
 * payloads (title/description/OG/Twitter/canonical) and the JSON-LD graphs.
 * All pure so the structured output is unit-testable.
 */
import { siteOrigin } from "./site";

export function canonicalUrl(origin: string, path: string): string {
  const cleanOrigin = origin.replace(/\/$/, "");
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${cleanOrigin}${cleanPath}`;
}

export interface PageHeadInput {
  title: string;
  description: string;
  /** Canonical path on the marketing site ("" for the home page). */
  path: string;
  /** Origin override for tests; defaults to PUBLIC_SITE_URL. */
  origin?: string;
  indexable?: boolean;
}

/** Standard head payload for a marketing page (meta + OG/Twitter + canonical). */
export function pageHead(input: PageHeadInput): {
  meta: Array<Record<string, string>>;
  links: Array<Record<string, string>>;
} {
  const origin = (input.origin ?? siteOrigin()).replace(/\/$/, "");
  const url = canonicalUrl(origin, input.path || "/");
  const indexable = input.indexable !== false;
  return {
    meta: [
      { title: input.title },
      { name: "description", content: input.description },
      { property: "og:title", content: input.title },
      { property: "og:description", content: input.description },
      { property: "og:url", content: url },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "NUMO" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: input.title },
      { name: "twitter:description", content: input.description },
      ...(indexable ? [] : [{ name: "robots", content: "noindex, nofollow" }]),
    ],
    links: [{ rel: "canonical", href: url }],
  };
}

/** Organization + WebSite graph for the landing page. */
export function organizationJsonLd(origin: string): Record<string, unknown> {
  const base = origin.replace(/\/$/, "");
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${base}/#organization`,
        name: "NUMO",
        url: base,
        description: "Local food, fair to restaurants. NUMO charges restaurants a subscription — never a commission on food.",
        contactPoint: {
          "@type": "ContactPoint",
          email: process.env.PUBLIC_CONTACT_EMAIL || "hello@numo.co.za",
          contactType: "customer support",
          areaServed: "ZA",
          availableLanguage: ["en"],
        },
      },
      {
        "@type": "WebSite",
        "@id": `${base}/#website`,
        name: "NUMO",
        url: base,
        publisher: { "@id": `${base}/#organization` },
        inLanguage: "en-ZA",
      },
    ],
  };
}

/** Product/Offer graph for the pricing surfaces (one Product per plan). */
export function pricingJsonLd(plans: Array<Record<string, unknown>>, origin: string): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@graph": plans.map((p) => ({ "@context": "https://schema.org", ...p })),
  };
}
