/**
 * Client-only PWA boot for the restaurant portal (iteration-9). Mounted once
 * from the root document: registers /sw.js, shows the "new version available"
 * banner and re-subscribes silently after pushsubscriptionchange (only when
 * permission was already granted and the session is live).
 */
import { useEffect, useState } from "react";
import {
  activateWaitingServiceWorker,
  enablePush,
  onPushResubscribeRequested,
  registerServiceWorker,
} from "../lib/pwa";

export function PwaBoot() {
  const [updateReady, setUpdateReady] = useState(false);
  const [updateDismissed, setUpdateDismissed] = useState(false);

  useEffect(() => {
    let disposed = false;
    void registerServiceWorker({
      onUpdateReady: () => {
        if (!disposed) setUpdateReady(true);
      },
    });
    const off = onPushResubscribeRequested(() => {
      if (typeof Notification !== "undefined" && Notification.permission === "granted") {
        void enablePush({ silent: true });
      }
    });
    return () => {
      disposed = true;
      off();
    };
  }, []);

  if (!updateReady || updateDismissed) return null;

  return (
    <div
      role="status"
      className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-t-xl border border-stone-200 bg-white px-4 py-3 shadow-lg dark:border-stone-700 dark:bg-stone-900"
    >
      <p className="text-sm text-stone-700 dark:text-stone-200">
        A new version of the portal is available.
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="rounded-lg bg-ink px-3 py-1.5 text-sm font-medium text-ink-contrast hover:opacity-90 dark:bg-emerald-600 dark:hover:bg-emerald-500"
          onClick={() => {
            activateWaitingServiceWorker();
            navigator.serviceWorker.addEventListener("controllerchange", () => window.location.reload(), {
              once: true,
            });
          }}
        >
          Refresh
        </button>
        <button
          type="button"
          className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm text-stone-600 hover:bg-stone-50 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800"
          onClick={() => setUpdateDismissed(true)}
        >
          Later
        </button>
      </div>
    </div>
  );
}

/**
 * Header opt-in for order notifications (iteration-9). Honest about every
 * outcome — including "push not configured on this deployment" when the
 * deployment has no VAPID keys.
 */
export function PushOptInButton() {
  const [outcome, setOutcome] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <span className="flex items-center gap-2" data-push-optin={true}>
      {outcome ? <span className="text-xs text-stone-500 dark:text-stone-400">{outcome}</span> : null}
      <button
        type="button"
        disabled={busy}
        className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-50 disabled:opacity-50 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800"
        onClick={() => {
          setBusy(true);
          void enablePush()
            .then((res) => {
              setOutcome(
                res.status === "enabled"
                  ? "Order notifications on"
                  : (res.message ?? `Push unavailable (${res.status})`),
              );
            })
            .finally(() => setBusy(false));
        }}
      >
        {busy ? "Enabling…" : "Notifications"}
      </button>
    </span>
  );
}
