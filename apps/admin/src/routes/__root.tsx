// Toolchain appeasement ONLY — TanStack Start's router plugin requires a
// routes directory with a root route, even when routes are defined in code.
// This generated tree is NOT imported anywhere: the real route tree is built
// manually in src/app/routes.tsx (see README "Routing" for the trade-off).
import { createRootRoute } from "@tanstack/react-router";

export const Route = createRootRoute({});
