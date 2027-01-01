/**
 * PWA + push payload pure helpers (iteration-9). The manifest test reads the
 * actual public/manifest.webmanifest; the cache-rule test imports the exact
 * pwa-shared.js the service worker ships.
 */
import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { validateManifest } from "../manifest";
import { buildOrderStatusPushPayload, ORDER_STATUS_URL } from "../push-payload";
import { isNeverCachePath, shouldAttemptCache } from "../../../public/pwa-shared.js";

function fakeRequest(url: string, method = "GET") {
  return { url, method, mode: "cors" };
}

describe("manifest.webmanifest", () => {
  it("ships a valid restaurant manifest (name, theme_color, display standalone)", async () => {
    const raw = await readFile(new URL("../../../public/manifest.webmanifest", import.meta.url), "utf8");
    const result = validateManifest(JSON.parse(raw));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.manifest.name).toBe("MunchMap Restaurants");
    expect(result.manifest.theme_color).toBe("#0C453C");
    expect(result.manifest.background_color).toBe("#FFFFFF");
    expect(result.manifest.display).toBe("standalone");
    expect(result.manifest.start_url).toBe("/");
  });

  it("rejects an invalid display mode", () => {
    const result = validateManifest({
      name: "MunchMap Restaurants",
      short_name: "Restaurants",
      display: "browser",
      theme_color: "#0C453C",
      background_color: "#FFFFFF",
      icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.join(" ")).toContain("display");
  });
});

describe("service worker cache rules", () => {
  it("never caches API or server-function paths", () => {
    expect(isNeverCachePath("/api/orders")).toBe(true);
    expect(isNeverCachePath("/_serverFn/updateOrderStatusFn")).toBe(true);
    expect(shouldAttemptCache(fakeRequest("https://portal.munchmap.example/_serverFn/ordersFn"), "https://portal.munchmap.example")).toBe(false);
    expect(isNeverCachePath("/assets/app.js")).toBe(false);
  });

  it("caches only same-origin GET static assets", () => {
    expect(shouldAttemptCache(fakeRequest("https://portal.munchmap.example/assets/kds-abc123.js"), "https://portal.munchmap.example")).toBe(true);
    expect(shouldAttemptCache(fakeRequest("https://portal.munchmap.example/_serverFn/ordersFn", "POST"), "https://portal.munchmap.example")).toBe(false);
    expect(shouldAttemptCache(fakeRequest("https://pb.example/api/collections/records"), "https://portal.munchmap.example")).toBe(false);
  });
});

describe("order-status push payload builder", () => {
  it("builds the preparing payload with the order reference and track action", () => {
    const payload = buildOrderStatusPushPayload({ status: "preparing", orderId: "abc123", orderReference: "MM-4F2K" });
    expect(payload).not.toBeNull();
    expect(payload?.body).toContain("MM-4F2K");
    expect(payload?.body).toContain("is being prepared");
    expect(payload?.tag).toBe("order-abc123-preparing");
    expect(payload?.url).toBe(ORDER_STATUS_URL);
    expect(payload?.actions).toEqual([{ action: "track", title: "Track order" }]);
  });

  it("builds the collected payload and returns null for statuses with no customer copy", () => {
    const collected = buildOrderStatusPushPayload({ status: "collected", orderId: "abc123", orderReference: "MM-4F2K" });
    expect(collected?.body).toContain("collected");
    expect(collected?.tag).toBe("order-abc123-collected");
    expect(buildOrderStatusPushPayload({ status: "confirmed", orderId: "abc123", orderReference: "MM-4F2K" })).toBeNull();
    expect(buildOrderStatusPushPayload({ status: "cancelled", orderId: "abc123" })).toBeNull();
  });

  it("falls back to generic copy when the order has no reference", () => {
    const payload = buildOrderStatusPushPayload({ status: "preparing", orderId: "abc123" });
    expect(payload?.body).toBe("Your order is being prepared.");
  });
});
