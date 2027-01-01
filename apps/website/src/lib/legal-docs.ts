/**
 * Legal document loading (pure, fs-based) — reads the four DRAFT policy docs
 * from the monorepo docs/ directory. Doc dir resolution: LEGAL_DOCS_DIR
 * override first, then a walk-up from the process cwd (dev and
 * `node .output/server/index.mjs` both run with cwd = apps/website).
 * The server function wrapper lives in server/legal.ts; this module stays
 * import-safe for tests.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { extractLastUpdated, renderMarkdown, DRAFT_BANNER_TEXT } from "./markdown";

export const LEGAL_SLUGS = ["terms", "privacy", "paia", "refund"] as const;
export type LegalSlug = (typeof LEGAL_SLUGS)[number];

export const DOC_BY_SLUG: Record<LegalSlug, string> = {
  terms: "terms-of-service.md",
  privacy: "privacy-policy.md",
  paia: "paia-manual.md",
  refund: "refund-dispute-policy.md",
};

export const TITLE_BY_SLUG: Record<LegalSlug, string> = {
  terms: "Terms of Service",
  privacy: "Privacy Policy",
  paia: "PAIA Manual",
  refund: "Refund & Dispute Policy",
};

export interface LegalDoc {
  slug: LegalSlug;
  title: string;
  html: string;
  lastUpdated: string;
  draftBanner: string;
  found: boolean;
}

function resolveDocsDir(): string {
  if (process.env.LEGAL_DOCS_DIR) return process.env.LEGAL_DOCS_DIR;
  let dir = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "docs", "terms-of-service.md"))) return join(dir, "docs");
    dir = dirname(dir);
  }
  return resolve(process.cwd(), "../../docs");
}

export function readLegalDoc(slug: LegalSlug): LegalDoc {
  const path = join(resolveDocsDir(), DOC_BY_SLUG[slug]);
  try {
    const markdown = readFileSync(path, "utf8");
    return {
      slug,
      title: TITLE_BY_SLUG[slug],
      html: renderMarkdown(markdown),
      lastUpdated: extractLastUpdated(markdown),
      draftBanner: DRAFT_BANNER_TEXT,
      found: true,
    };
  } catch {
    return {
      slug,
      title: TITLE_BY_SLUG[slug],
      html: "",
      lastUpdated: "",
      draftBanner: DRAFT_BANNER_TEXT,
      found: false,
    };
  }
}
