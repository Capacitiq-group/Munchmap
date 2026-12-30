import { defineConfig } from "vitest/config";

/**
 * Vitest explicitly configured (rather than reusing vite.config.ts) so the
 * test run never loads the TanStack Start plugin chain.
 */
export default defineConfig({
  test: {
    include: ["src/lib/__tests__/**/*.test.ts"],
    environment: "node",
  },
});
