import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";

/**
 * Code-based routing. Route generation is disabled: the route tree is built
 * programmatically in src/route-tree.tsx so type-checking never depends on
 * router codegen.
 *
 * The Start tooling reads a build-time routes manifest from
 * `globalThis.TSS_ROUTES_MANIFEST` (normally written by the file-based
 * generator). With generation disabled we provide the same shape ourselves,
 * mirroring the route tree in src/route-tree.tsx. Keys are route full paths;
 * every entry needs a filePath (used for dev-time CSS collection and client
 * chunk matching — there are no per-route chunks in this build).
 */
interface StartRoutesManifestEntry {
  filePath: string;
  children?: string[];
}

const ROUTE_TREE_FILE = "src/route-tree.tsx";

const startRoutesManifest: Record<string, StartRoutesManifestEntry> = {
  __root__: {
    filePath: ROUTE_TREE_FILE,
    children: ["/", "/auth", "/app"],
  },
  "/": { filePath: ROUTE_TREE_FILE },
  "/auth": {
    filePath: ROUTE_TREE_FILE,
    children: [
      "/auth/login",
      "/auth/register",
      "/auth/verify-email",
      "/auth/mfa-setup",
      "/auth/forgot-password",
      "/auth/reset-password",
    ],
  },
  "/auth/login": { filePath: ROUTE_TREE_FILE },
  "/auth/register": { filePath: ROUTE_TREE_FILE },
  "/auth/verify-email": { filePath: ROUTE_TREE_FILE },
  "/auth/mfa-setup": { filePath: ROUTE_TREE_FILE },
  "/auth/forgot-password": { filePath: ROUTE_TREE_FILE },
  "/auth/reset-password": { filePath: ROUTE_TREE_FILE },
  "/app": {
    filePath: ROUTE_TREE_FILE,
    children: [
      "/app/dashboard",
      "/app/onboarding",
      "/app/menu",
      "/app/orders",
      "/app/counter",
      "/app/waiter",
      "/app/tables",
      "/app/kds",
      "/app/website",
      "/app/reviews",
      "/app/billing",
      "/app/settings",
      "/app/staff",
      "/app/promotions",
    ],
  },
  "/app/dashboard": { filePath: ROUTE_TREE_FILE },
  "/app/onboarding": { filePath: ROUTE_TREE_FILE },
  "/app/menu": { filePath: ROUTE_TREE_FILE },
  "/app/orders": { filePath: ROUTE_TREE_FILE },
  "/app/counter": { filePath: ROUTE_TREE_FILE },
  "/app/waiter": { filePath: ROUTE_TREE_FILE },
  "/app/tables": { filePath: ROUTE_TREE_FILE },
  "/app/kds": { filePath: ROUTE_TREE_FILE },
  "/app/website": { filePath: ROUTE_TREE_FILE },
  "/app/reviews": { filePath: ROUTE_TREE_FILE },
  "/app/billing": { filePath: ROUTE_TREE_FILE },
  "/app/settings": { filePath: ROUTE_TREE_FILE },
  "/app/staff": { filePath: ROUTE_TREE_FILE },
  "/app/promotions": { filePath: ROUTE_TREE_FILE },
};

(globalThis as { TSS_ROUTES_MANIFEST?: Record<string, StartRoutesManifestEntry> }).TSS_ROUTES_MANIFEST =
  startRoutesManifest;

export default defineConfig({
  server: {
    port: 3000,
  },
  plugins: [
    // Tailwind must run BEFORE tanstackStart so utility classes are generated
    // for the CSS the Start plugin collects (matching the other three apps —
    // this was missing, which shipped the portal with zero utilities).
    tailwindcss(),
    tanstackStart({
      router: {
        enableRouteGeneration: false,
      },
    }),
    react(),
  ],
});
