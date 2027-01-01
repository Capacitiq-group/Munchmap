/**
 * Client-only PWA boot (iteration-9). Mounted once from the root document.
 *
 * Responsibilities:
 *  - registers /sw.js and shows a "new version available" banner when a
 *    worker is waiting; Refresh activates it, dismiss hides for this visit;
 *  - re-runs the silent push subscription when the worker reports
 *    pushsubscriptionchange (permission already granted required);
 *  - customer only: the "Install MunchMap" banner on beforeinstallprompt,
 *    with a dismissal remembered for 30 days (localStorage).
 *
 * SSR-safe: everything runs inside useEffect.
 */
import { useEffect, useState } from "react";
import {
  activateWaitingServiceWorker,
  enablePush,
  onPushResubscribeRequested,
  registerServiceWorker,
} from "../lib/pwa";
import {
  dismissInstallBanner,
  readInstallDismissal,
  shouldShowInstallBanner,
} from "../lib/install-prompt";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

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
    // Silent re-subscribe only when permission was already granted —
    // enablePush({ silent }) never prompts.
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
      <p className="text-sm text-stone-700">A new version of MunchMap is available.</p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-dark"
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

/** Customer-only install banner (beforeinstallprompt + 30-day dismissal). */
export function InstallBanner() {
  const [event, setEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [visible, setVisible] = useState(false);
  const [dismissedNow, setDismissedNow] = useState(false);

  useEffect(() => {
    // Hide for this visit if the 30-day dismissal window is still active.
    const last = readInstallDismissal(window.localStorage);
    if (!shouldShowInstallBanner(last, Date.now())) {
      setDismissedNow(true);
      return;
    }
    const onPrompt = (nativeEvent: Event) => {
      nativeEvent.preventDefault();
      setEvent(nativeEvent as BeforeInstallPromptEvent);
      setVisible(true);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  if (!visible || dismissedNow || !event) return null;

  return (
    <div
      role="status"
      className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-t-xl border border-brand-soft bg-white px-4 py-3 shadow-lg"
    >
      <div>
        <p className="text-sm font-medium text-stone-800">Install MunchMap</p>
        <p className="text-xs text-stone-500">Track your orders from your home screen.</p>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-dark"
          onClick={() => {
            void event.prompt();
            setVisible(false);
          }}
        >
          Install
        </button>
        <button
          type="button"
          aria-label="Dismiss install banner"
          className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm text-stone-600 hover:bg-stone-50"
          onClick={() => {
            dismissInstallBanner(window.localStorage, Date.now());
            setVisible(false);
            setDismissedNow(true);
          }}
        >
          Not now
        </button>
      </div>
    </div>
  );
}
