/**
 * NUMO customer app service worker (iteration-9).
 *
 * Module worker registered at /sw.js with { type: "module" } so it can share
 * the cache rules with the app tests (see pwa-shared.js — single source of
 * truth).
 *
 * Strategy:
 *  - Precache: the offline fallback, manifest and icons (the app shell —
 *    pages themselves are SSR'd and session-aware, so HTML navigations are
 *    NEVER cached).
 *  - Navigations: network-first; failure falls back to /offline.html.
 *  - Same-origin static assets: stale-while-revalidate.
 *  - API + server functions: always the network, never cached
 *    (pwa-shared.js rules). Cross-origin (PocketBase SDK) is untouched.
 *  - Push: showNotification from the JSON payload sent by services/api
 *    PushService ({ title, body, tag, url, actions }).
 *  - pushsubscriptionchange: asks the app to re-subscribe (the VAPID key and
 *    signed-in user live app-side; the worker just signals).
 */

import { shouldAttemptCache, isNavigationRequest } from "./pwa-shared.js";

const VERSION = "mm-customer-v1";
const PRECACHE = `${VERSION}-precache`;
const RUNTIME = `${VERSION}-runtime`;
const OFFLINE_URL = "/offline.html";

const PRECACHE_URLS = [
  OFFLINE_URL,
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-192.png",
  "/icons/icon-maskable-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(PRECACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      // A failed precache must not leave a broken install behind.
      .catch((err) => console.warn("[sw] precache incomplete:", String(err))),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== PRECACHE && key !== RUNTIME)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") {
    self.skipWaiting();
    self.addEventListener("activate", () => {
      self.clients.matchAll().then((cs) => cs.forEach((c) => c.postMessage({ type: "SW_UPDATED" })));
    });
  }
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // API + server-function calls: straight to the network, never cached.
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (isNavigationRequest(request)) {
    event.respondWith(
      (async () => {
        try {
          return await fetch(request);
        } catch {
          const offline = await caches.match(OFFLINE_URL);
          return (
            offline ??
            new Response("You are offline.", { status: 503, headers: { "Content-Type": "text/plain" } })
          );
        }
      })(),
    );
    return;
  }

  if (shouldAttemptCache(request, self.location.origin)) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(request);
        const network = fetch(request)
          .then((response) => {
            if (response && response.ok) {
              const copy = response.clone();
              void caches.open(RUNTIME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => cached ?? Response.error());
        // Stale-while-revalidate: answer fast, refresh in the background.
        return cached ?? network;
      })(),
    );
  }
});

function notificationDefaults() {
  return {
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
  };
}

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data ? event.data.text() : "" };
  }
  const title = typeof payload.title === "string" && payload.title ? payload.title : "NUMO";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof payload.body === "string" ? payload.body : "",
      tag: typeof payload.tag === "string" ? payload.tag : undefined,
      icon: notificationDefaults().icon,
      badge: notificationDefaults().badge,
      actions: Array.isArray(payload.actions)
        ? payload.actions
            .filter((a) => a && typeof a.action === "string" && typeof a.title === "string")
            .slice(0, 2)
            .map((a) => ({ action: a.action, title: a.title }))
        : undefined,
      data: { url: typeof payload.url === "string" ? payload.url : "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || "/";
  const targetUrl = new URL(target, self.location.origin).href;
  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      // Focus an existing tab on the target URL before opening a new one.
      const existing = clients.find((client) => client.url.startsWith(targetUrl));
      if (existing) {
        await existing.focus();
        return;
      }
      const anyTab = clients[0];
      if (anyTab) {
        await anyTab.navigate(targetUrl);
        await anyTab.focus();
        return;
      }
      await self.clients.openWindow(targetUrl);
    })(),
  );
});

self.addEventListener("pushsubscriptionchange", (event) => {
  // The app owns the VAPID key + auth state — signal it to re-subscribe.
  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of clients) {
        client.postMessage({ type: "mm-push-resubscribe" });
      }
    })(),
  );
});
