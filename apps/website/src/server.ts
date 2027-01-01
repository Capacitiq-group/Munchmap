/**
 * Custom TanStack Start server entry.
 *
 * Intercepts /sitemap.xml and /robots.txt BEFORE the router handler so they
 * return pure text/XML with no app shell — the code-based route tree has no
 * file-route handler equivalent in this Start version. Everything else
 * falls through unchanged.
 */
import { createStartHandler, defaultStreamHandler } from "@tanstack/react-start/server";
import { buildRobotsTxt, buildSitemapXml } from "./lib/sitemap";
import { siteOrigin } from "./lib/site";

const routerHandler = createStartHandler(defaultStreamHandler);

type ServerArgs = Parameters<ReturnType<typeof createStartHandler>>;

const server = {
  async fetch(...args: ServerArgs): Promise<Response> {
    const request = args[0] as Request;
    const url = new URL(request.url);
    if (url.pathname === "/sitemap.xml") {
      const xml = buildSitemapXml(siteOrigin());
      return new Response(xml, { headers: { "content-type": "application/xml; charset=utf-8" } });
    }
    if (url.pathname === "/robots.txt") {
      const txt = buildRobotsTxt(siteOrigin());
      return new Response(txt, { headers: { "content-type": "text/plain; charset=utf-8" } });
    }
    if (url.pathname === "/health") {
      return new Response(JSON.stringify({ status: "ok", app: "website" }), {
        headers: { "content-type": "application/json" },
      });
    }
    return routerHandler(...args);
  },
};

export default server;
