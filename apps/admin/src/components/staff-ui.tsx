/**
 * Shared staff-console UI primitives: loading skeletons, empty states, the
 * sign-in prompt (with returnTo redirect) and the session-expired mapping.
 *
 * Session-expired mapping: every server function re-validates the staff
 * token via authRefresh — a 401 there surfaces as StaffGuardError "Session
 * expired — sign in again." Pages catch errors through
 * isSessionExpiredError and redirect to /login?notice=session_expired
 * (preserving the current path as returnTo).
 */
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { Card } from "@munchmap/ui";
import type { ReactNode } from "react";

const SESSION_EXPIRED_MARKERS = [
  "session expired",
  "sign in as platform staff",
  "not_authenticated",
];

/** True when a caught server-function error means the staff token is dead. */
export function isSessionExpiredError(err: unknown): boolean {
  const message = err instanceof Error ? `${err.message} ${err.name}` : String(err ?? "");
  return SESSION_EXPIRED_MARKERS.some((marker) => message.toLowerCase().includes(marker));
}

/** Builds a /login URL that returns to `path` after sign-in. */
export function loginPathFor(path: string, notice?: "session_expired"): string {
  const params = new URLSearchParams();
  if (path && path !== "/login") params.set("returnTo", path);
  if (notice) params.set("notice", notice);
  const qs = params.toString();
  return qs ? `/login?${qs}` : "/login";
}

/**
 * Hook: call inside a load()'s catch — redirects to /login with the
 * session-expired notice when the error is a dead staff token, and reports
 * whether it handled the error (so pages don't double-render an error card).
 */
export function useStaffErrorRedirect(): (err: unknown) => boolean {
  const navigate = useNavigate();
  const location = useLocation();
  return (err: unknown) => {
    if (!isSessionExpiredError(err)) return false;
    void navigate({ to: loginPathFor(location.pathname, "session_expired") });
    return true;
  };
}

export function SignInPrompt({ title = "Staff sign-in required" }: { title?: string }) {
  const location = useLocation();
  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <Card className="text-center">
        <h1 className="text-xl font-semibold text-stone-800">{title}</h1>
        <p className="mt-2 text-sm text-stone-500">
          This console area is restricted to MunchMap platform staff (re-verified server-side on
          every operation).
        </p>
        <Link
          to={loginPathFor(location.pathname)}
          className="mt-4 inline-block text-sm font-medium text-brand hover:underline"
        >
          Go to sign-in
        </Link>
      </Card>
    </main>
  );
}

export function CardSkeleton({ lines = 6 }: { lines?: number }) {
  return (
    <Card>
      <div className="animate-pulse" role="status" aria-label="Loading">
        <div className="h-4 w-40 rounded bg-stone-200" />
        {Array.from({ length: lines }).map((_, i) => (
          <div key={i} className="mt-3 h-3 w-full rounded bg-stone-100" style={{ width: `${92 - (i % 4) * 12}%` }} />
        ))}
        <span className="sr-only">Loading…</span>
      </div>
    </Card>
  );
}

export function TableSkeleton({ rows = 5, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <Card className="overflow-hidden p-0">
      <div className="animate-pulse" role="status" aria-label="Loading">
        <div className="flex gap-4 border-b border-stone-200 px-4 py-3">
          {Array.from({ length: cols }).map((_, i) => (
            <div key={i} className="h-3 flex-1 rounded bg-stone-200" />
          ))}
        </div>
        {Array.from({ length: rows }).map((_, r) => (
          <div key={r} className="flex gap-4 border-b border-stone-100 px-4 py-3 last:border-0">
            {Array.from({ length: cols }).map((_, c) => (
              <div
                key={c}
                className="h-3 flex-1 rounded bg-stone-100"
                style={{ opacity: 1 - r * 0.12 }}
              />
            ))}
          </div>
        ))}
        <span className="sr-only">Loading…</span>
      </div>
    </Card>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-dashed border-stone-300 bg-white px-6 py-10 text-center">
      <p className="text-sm font-medium text-stone-700">{title}</p>
      {hint ? <p className="mt-1 text-xs text-stone-400">{hint}</p> : null}
    </div>
  );
}

export function QueueError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
      {message}
      {onRetry ? (
        <button type="button" onClick={onRetry} className="ml-3 font-medium underline">
          Retry
        </button>
      ) : null}
    </div>
  );
}

export function ActionOutcome({ result, okMessage }: { result: { ok: boolean; message?: string; code?: string } | null; okMessage: string }) {
  if (!result) return null;
  return (
    <div
      className={`rounded-lg px-3 py-2 text-sm ${
        result.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"
      }`}
    >
      {result.ok ? okMessage : result.message ?? result.code ?? "Action failed."}
    </div>
  );
}

export type { ReactNode };
