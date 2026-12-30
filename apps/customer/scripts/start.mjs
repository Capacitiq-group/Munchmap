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

serve(
  { fetch: handler.fetch, middleware: [serveStatic({ dir: clientDir })] },
);
console.log(
  `@munchmap/app-customer listening on http://localhost:${process.env.PORT ?? 3000}`,
);
