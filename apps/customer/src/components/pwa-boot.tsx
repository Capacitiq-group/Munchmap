/**
 * Client-only PWA boot (iteration-9). Mounted once from the root document.
 *
 * Responsibilities:
 *  - registers /sw.js and shows a "new version available" banner when a
 *    worker is waiting; Refresh activates it, dismiss hides for this visit;
 *  - re-runs the silent push subscription when the worker reports
 *    pushsubscriptionchange (permission already granted required);
 *  - customer only: the "Install NUMO" banner on beforeinstallprompt,
 *    with a dismissal remembered for 30 days (localStorage).
 *
 * SSR-safe: everything runs inside useEffect.
 */
import { Button } from "@numo/ui";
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
      className="fixed inset-x-0 bottom-16 z-50 md:bottom-4 mx-auto flex max-w-md items-center justify-between gap-3 rounded-t-xl border border-line bg-white px-4 py-3 shadow-lg"
    >
      <p className="text-sm text-ink-deep">A new version of NUMO is available.</p>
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
          className="rounded-lg border border-line-strong px-3 py-1.5 text-sm text-ink-soft-2 hover:bg-wash"
          onClick={() => setUpdateDismissed(true)}
        >
          Later
        </button>
      </div>
    </div>
  );
}

/** Customer-only install banner (beforeinstallprompt + 30-day dismissal). */
/**
 * Update prompt (iteration-14 §52): when the service worker finishes
 * installing a new version, offer a refresh. Never interrupts an active
 * order action silently — the bar waits until dismissed or accepted.
 */
export function UpdatePrompt() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    let reg: ServiceWorkerRegistration | null = null;
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === "SW_UPDATED") setReady(true);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    navigator.serviceWorker.ready.then((r) => {
      reg = r;
      if (reg.waiting) setReady(true);
      reg.addEventListener("updatefound", () => {
        const nw = reg!.installing;
        nw?.addEventListener("statechange", () => {
          if (nw.state === "installed" && navigator.serviceWorker.controller) setReady(true);
        });
      });
    });
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, []);
  if (!ready) return null;
  return (
    <div className="fixed inset-x-0 bottom-16 z-50 md:bottom-4 mx-auto flex max-w-md items-center justify-between gap-3 rounded-t-xl border border-line bg-white px-4 py-3 shadow-lg" data-testid="sw-update-prompt">
      <p className="text-sm font-semibold text-ink">New version available</p>
      <Button
        onClick={() => {
          const mw = navigator.serviceWorker.controller;
          mw?.postMessage({ type: "SKIP_WAITING" });
          window.location.reload();
        }}
      >
        Refresh
      </Button>
    </div>
  );
}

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
      className="fixed inset-x-0 bottom-16 z-50 md:bottom-4 mx-auto flex max-w-md items-center justify-between gap-3 rounded-t-xl border border-brand-soft bg-white px-4 py-3 shadow-lg"
    >
      <div>
        <p className="text-sm font-medium text-ink">Install NUMO</p>
        <p className="text-xs text-ink-soft">Track your orders from your home screen.</p>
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
          className="rounded-lg border border-line-strong px-3 py-1.5 text-sm text-ink-soft-2 hover:bg-wash"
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
