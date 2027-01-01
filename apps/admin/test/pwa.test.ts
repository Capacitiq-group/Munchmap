/**
 * PWA pure helpers (iteration-9). The manifest test reads the actual
 * public/manifest.webmanifest; the cache-rule test imports the exact
 * pwa-shared.js the service worker ships.
 */
import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { validateManifest } from "../src/lib/manifest";
import { isNeverCachePath, shouldAttemptCache } from "../public/pwa-shared.js";

function fakeRequest(url: string, method = "GET") {
  return { url, method, mode: "cors" };
}

describe("manifest.webmanifest", () => {
  it("ships a valid admin manifest (name, theme_color, dark background)", async () => {
    const raw = await readFile(new URL("../public/manifest.webmanifest", import.meta.url), "utf8");
    const result = validateManifest(JSON.parse(raw));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.manifest.name).toBe("MunchMap Admin");
    expect(result.manifest.short_name).toBe("Admin");
    expect(result.manifest.theme_color).toBe("#0C453C");
    expect(result.manifest.background_color).toBe("#161616");
    expect(result.manifest.display).toBe("standalone");
    expect(result.manifest.start_url).toBe("/");
  });

  it("rejects a manifest without a name", () => {
    const result = validateManifest({
      short_name: "Admin",
      display: "standalone",
      theme_color: "#0C453C",
      background_color: "#161616",
      icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toContain("name is required");
  });
});

describe("service worker cache rules", () => {
  it("never caches API or server-function paths", () => {
    expect(isNeverCachePath("/api/fee-report")).toBe(true);
    expect(isNeverCachePath("/_serverFn/refundsFn")).toBe(true);
    expect(shouldAttemptCache(fakeRequest("https://admin.munchmap.example/api/subscriptions"), "https://admin.munchmap.example")).toBe(false);
    expect(shouldAttemptCache(fakeRequest("https://admin.munchmap.example/_serverFn/auditFn", "POST"), "https://admin.munchmap.example")).toBe(false);
  });

  it("caches only same-origin GET static assets", () => {
    expect(shouldAttemptCache(fakeRequest("https://admin.munchmap.example/assets/console-abc123.js"), "https://admin.munchmap.example")).toBe(true);
    expect(shouldAttemptCache(fakeRequest("https://admin.munchmap.example/icons/icon-512.png"), "https://admin.munchmap.example")).toBe(true);
    expect(shouldAttemptCache(fakeRequest("https://admin.munchmap.example/api/refunds", "POST"), "https://admin.munchmap.example")).toBe(false);
    expect(shouldAttemptCache(fakeRequest("https://other.example/assets/app.js"), "https://admin.munchmap.example")).toBe(false);
  });
});
