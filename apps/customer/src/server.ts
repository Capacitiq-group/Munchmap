/**
 * Custom TanStack Start server entry.
 *
 * Intercepts the SEO endpoints (iteration 3 §11) BEFORE the router handler
 * so /sitemap.xml and /robots.txt return pure text/XML with no app shell —
 * the code-based route tree has no file-route handler equivalent in this
 * Start version. Everything else falls through unchanged.
 */
import { createStartHandler, defaultStreamHandler } from "@tanstack/react-start/server";
import { renderSitemapXml, renderRobotsTxt } from "./server/seo-handlers";

const routerHandler = createStartHandler(defaultStreamHandler);

type ServerArgs = Parameters<ReturnType<typeof createStartHandler>>;

const server = {
  async fetch(...args: ServerArgs): Promise<Response> {
    const request = args[0] as Request;
    const url = new URL(request.url);
    if (url.pathname === "/sitemap.xml") {
      try {
        const xml = await renderSitemapXml();
        return new Response(xml, { headers: { "content-type": "application/xml; charset=utf-8" } });
      } catch (err) {
        return new Response(
          `<?xml version="1.0" encoding="UTF-8"?>\n<!-- sitemap unavailable: ${err instanceof Error ? err.message : "error"} -->\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"/>\n`,
          { status: 200, headers: { "content-type": "application/xml; charset=utf-8" } },
        );
      }
    }
    if (url.pathname === "/health") {
      // Iteration-5 pilot: liveness endpoint (app reachable). Dependency
      // checks live in scripts/smoke-pilot.mjs.
      return new Response(JSON.stringify({ status: "ok", app: "customer" }), {
        headers: { "content-type": "application/json" },
      });
    }
    if (url.pathname === "/robots.txt") {
      const txt = await renderRobotsTxt();
      return new Response(txt, { headers: { "content-type": "text/plain; charset=utf-8" } });
    }
    return routerHandler(...args);
  },
};

export default server;
