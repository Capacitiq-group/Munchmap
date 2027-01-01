/**
 * PWA + push pure helpers (iteration-9). The manifest test reads the actual
 * public/manifest.webmanifest so the shipped artifact can never drift from
 * the validator; the cache-rule test imports the exact pwa-shared.js the
 * service worker ships.
 */
import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { validateManifest } from "../src/lib/manifest";
import {
  shouldShowInstallBanner,
  readInstallDismissal,
  dismissInstallBanner,
  INSTALL_DISMISS_WINDOW_DAYS,
} from "../src/lib/install-prompt";
import { isNeverCachePath, shouldAttemptCache } from "../public/pwa-shared.js";

const DAY_MS = 24 * 60 * 60 * 1000;

function fakeRequest(url: string, method = "GET") {
  return { url, method, mode: "cors" };
}

describe("manifest.webmanifest", () => {
  it("ships a valid customer manifest (name, theme_color, display standalone, portrait)", async () => {
    const raw = await readFile(new URL("../public/manifest.webmanifest", import.meta.url), "utf8");
    const result = validateManifest(JSON.parse(raw));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.manifest.name).toBe("MunchMap");
    expect(result.manifest.theme_color).toBe("#0C453C");
    expect(result.manifest.background_color).toBe("#FFFFFF");
    expect(result.manifest.display).toBe("standalone");
    expect(result.manifest.orientation).toBe("portrait");
    expect(result.manifest.start_url).toBe("/");
    expect(result.manifest.scope).toBe("/");
  });

  it("rejects a manifest without a valid theme_color", () => {
    const missing = validateManifest({ name: "MunchMap", display: "standalone", icons: [{ src: "/a.png", sizes: "192x192" }] });
    expect(missing.ok).toBe(false);
    const badColor = validateManifest({ name: "MunchMap", display: "standalone", theme_color: "dark green", background_color: "#FFFFFF", icons: [{ src: "/a.png", sizes: "192x192" }] });
    expect(badColor.ok).toBe(false);
  });
});

describe("service worker cache rules", () => {
  it("never caches API or server-function paths", () => {
    expect(isNeverCachePath("/api/orders")).toBe(true);
    expect(isNeverCachePath("/_serverFn/createOrder")).toBe(true);
    expect(shouldAttemptCache(fakeRequest("https://munchmap.example/api/orders"), "https://munchmap.example")).toBe(false);
    expect(shouldAttemptCache(fakeRequest("https://munchmap.example/_serverFn/homeDataFn"), "https://munchmap.example")).toBe(false);
  });

  it("caches only same-origin GET static assets", () => {
    expect(shouldAttemptCache(fakeRequest("https://munchmap.example/assets/app-abc123.css"), "https://munchmap.example")).toBe(true);
    expect(shouldAttemptCache(fakeRequest("https://munchmap.example/icons/icon-192.png"), "https://munchmap.example")).toBe(true);
    expect(shouldAttemptCache(fakeRequest("https://other.example/assets/app.js"), "https://munchmap.example")).toBe(false);
    expect(shouldAttemptCache(fakeRequest("https://munchmap.example/api/orders", "POST"), "https://munchmap.example")).toBe(false);
  });
});

describe("install banner dismissal window", () => {
  it("shows before any dismissal and after the 30-day window", () => {
    expect(shouldShowInstallBanner(null, Date.now())).toBe(true);
    const now = 1_800_000_000_000;
    expect(shouldShowInstallBanner(now - 10 * DAY_MS, now)).toBe(false);
    expect(shouldShowInstallBanner(now - INSTALL_DISMISS_WINDOW_DAYS * DAY_MS, now)).toBe(true);
    expect(shouldShowInstallBanner(now - 31 * DAY_MS, now)).toBe(true);
    expect(INSTALL_DISMISS_WINDOW_DAYS).toBe(30);
  });

  it("round-trips the dismissal timestamp through storage", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    };
    expect(readInstallDismissal(storage)).toBeNull();
    const now = 1_733_568_000_000;
    dismissInstallBanner(storage, now);
    expect(readInstallDismissal(storage)).toBe(now);
    expect(shouldShowInstallBanner(readInstallDismissal(storage), now)).toBe(false);
  });
});
