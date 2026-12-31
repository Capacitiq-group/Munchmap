/**
 * Auth gate (iteration 6 §C): auth-gated routes (order status, credits,
 * account, support) redirect to /sign-in?returnTo=<current path> instead of
 * rendering an inline sign-in card. The redirect runs after mount so SSR
 * still renders the fallback prompt (auth lives in localStorage — the
 * server never knows), and signed-out visitors bounce back to the exact
 * page after login.
 */
import { useEffect } from "react";
import { buildSignInRedirect, parseReturnTo } from "../lib/routing";

export function AuthGate({ currentPath }: { currentPath: string }) {
  const target = buildSignInRedirect(parseReturnTo(currentPath).path);
  useEffect(() => {
    if (!target.ok) return;
    // Client-side redirect; SSR visitors see the prompt below.
    window.location.assign(target.href);
  }, [target.ok]);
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
          className="mt-4 inline-block rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark"
        >
          Sign in now
        </a>
      </div>
    </main>
  );
}
