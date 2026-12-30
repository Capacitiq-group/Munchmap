/**
 * Router entry for TanStack Start. The route tree is built in code (see
 * app/routes.tsx) — no file-routing codegen in the data path.
 */
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./app/routes";
import "./styles.css";

export function getRouter() {
  const router = createRouter({
    routeTree,
    defaultPreload: "intent",
    scrollRestoration: true,
  });
  return router;
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
