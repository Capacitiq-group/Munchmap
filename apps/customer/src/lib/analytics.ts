/**
 * Environment-gated analytics (iteration-13 §40). NO third-party script is
 * loaded unless the deployment provides PUBLIC_ANALYTICS_ID at build time;
 * the app must never depend on an analytics service. When configured this
 * stub records page views through fetch — swap in the provider loader here
 * without touching any page.
 */

const ANALYTICS_ID: string = (import.meta.env.VITE_ANALYTICS_ID as string | undefined) ?? "";

let initialised = false;

export function analyticsConfigured(): boolean {
  return ANALYTICS_ID.length > 0;
}

/** Safe to call from the root route on every navigation. */
export function trackPageView(path: string): void {
  if (!analyticsConfigured()) return; // §40: nothing loads when unconfigured
  if (initialised) return;
  initialised = true;
  // Minimal first-party beacon — no external script, no dependency.
  try {
    void fetch("/api/analytics/pageview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: ANALYTICS_ID, path, at: new Date().toISOString() }),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    /* analytics must never break the app */
  }
}
