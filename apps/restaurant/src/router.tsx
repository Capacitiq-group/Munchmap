/**
 * Router entry for TanStack Start. The Start vite plugin resolves this file
 * (src/router) as the app's router entry and calls `getRouter()` per request
 * on the server and once on the client for hydration.
 *
 * The route tree is code-based (src/route-tree.tsx) — no routeTree.gen.ts
 * codegen is involved, which keeps `tsc --noEmit` independent of the router
 * plugin.
 */

import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./route-tree.js";

export function getRouter() {
  const router = createRouter({
    routeTree,
    defaultPreload: "intent",
  });
  return router;
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
