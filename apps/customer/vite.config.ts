import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";
import viteReact from "@vitejs/plugin-react";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";

// The Start plugin (which includes the router plugin) must come BEFORE the
// JSX transform plugin.
export default defineConfig({
  plugins: [tailwindcss(), tanstackStart(), viteReact()],
});
