/**
 * Local production-server runner. `vite build` emits a fetch-handler at
 * dist/server/server.js (srvx-compatible) plus the static client bundle in
 * dist/client; this wraps the handler in srvx's node adapter and serves the
 * client assets so `pnpm start` works without a separate static host.
 */
import { serve } from "srvx/node";
import { serveStatic } from "srvx/static";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import handler from "../dist/server/server.js";

const here = dirname(fileURLToPath(import.meta.url));
const clientDir = join(here, "..", "dist", "client");

/**
 * srvx's static handler serves .webmanifest as application/octet-stream;
 * browsers require application/manifest+json for installability (iteration-9).
 */
function withManifestContentType(request, next) {
  return Promise.resolve(next()).then((response) => {
    if (!new URL(request.url).pathname.endsWith(".webmanifest") || !response.ok) return response;
    const type = response.headers.get("content-type") ?? "";
    if (type.includes("application/manifest+json")) return response;
    const headers = new Headers(response.headers);
    headers.set("content-type", "application/manifest+json; charset=utf-8");
    return new Response(response.body, { status: response.status, headers });
  });
}

serve(
  { fetch: handler.fetch, middleware: [withManifestContentType, serveStatic({ dir: clientDir })] },
);
console.log(
  `@munchmap/app-customer listening on http://localhost:${process.env.PORT ?? 3000}`,
);
