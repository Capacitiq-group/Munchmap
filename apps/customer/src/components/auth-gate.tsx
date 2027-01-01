/**
 * Auth gate (iteration 6 §C): auth-gated routes (order status, credits,
 * account, support) redirect to /sign-in?returnTo=<current path> instead of
 * rendering an inline sign-in card. The redirect runs after mount so SSR
 * still renders the fallback prompt (auth lives in localStorage — the
 * server never knows), and signed-out visitors bounce back to the exact
 * page after login.
 */
import { useEffect, useState } from "react";
import { buildSignInRedirect, parseReturnTo } from "../lib/routing";

export function AuthGate({ currentPath }: { currentPath: string }) {
  const target = buildSignInRedirect(parseReturnTo(currentPath).path);
  // The gate renders during SSR/hydration, when the localStorage-backed auth
  // store has not re-synced yet (getServerSnapshot returns null). Redirecting
  // on that first commit races the store update and bounces SIGNED-IN users
  // to /sign-in on a hard refresh. Give hydration one settle window: if the
  // parent re-renders with a session, this component unmounts and no
  // redirect fires.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSettled(true), 300);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!settled || !target.ok) return;
    // Client-side redirect; SSR visitors see the prompt below.
    window.location.assign(target.href);
  }, [settled, target.ok]);
  const href = target.ok ? target.href : "/sign-in";
  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center shadow-sm">
        <h1 className="text-xl font-semibold text-stone-800">Sign in required</h1>
        <p className="mx-auto mt-2 max-w-sm text-sm text-stone-500">
          This page is part of your account. Redirecting you to sign in — you will come straight
          back here afterwards.
        </p>
        <a
          href={href}
          className="mt-4 inline-block rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-ink-contrast hover:opacity-90"
        >
          Sign in now
        </a>
      </div>
    </main>
  );
}
