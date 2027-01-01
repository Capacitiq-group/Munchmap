/**
 * Client-only PWA boot for the staff console (iteration-9). Mounted once
 * from the root document: registers /sw.js, shows the "new version available"
 * banner and re-subscribes silently after pushsubscriptionchange (only when
 * permission was already granted and a staff session is live).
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
      className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-t-xl border border-stone-200 bg-white px-4 py-3 shadow-lg"
    >
      <p className="text-sm text-stone-700">A new version of the console is available.</p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="rounded-lg bg-ink px-3 py-1.5 text-sm font-medium text-ink-contrast hover:opacity-90"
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
          className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm text-stone-600 hover:bg-stone-50"
          onClick={() => setUpdateDismissed(true)}
        >
          Later
        </button>
      </div>
    </div>
  );
}
