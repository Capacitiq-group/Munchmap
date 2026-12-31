import { useState } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { Button, Card, Field, Input } from "@munchmap/ui";
import { signIn } from "../lib/auth";
import { parseReturnTo } from "../lib/routing";

/**
 * Sign-in (iteration 6 §C): consumes ?returnTo=<local path> (auth-gated
 * routes bounce here) and ?expired=1 (server functions threw
 * SessionExpiredError) — after login the customer lands back where they
 * started.
 */
export function SignInPage() {
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { returnTo?: string; expired?: string };
  const returnTo = parseReturnTo(search.returnTo).path;
  const expired = search.expired === "1";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await signIn(email.trim(), password);
      void navigate({ to: returnTo });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-md px-4 py-12">
      <Card>
        <h1 className="text-xl font-bold text-stone-800">Sign in</h1>
        <p className="mt-1 text-sm text-stone-500">Customer accounts only — no social login at launch.</p>
        {expired ? (
          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800" role="alert" data-session-expired={true}>
            Your session expired — sign in again to continue.
          </p>
        ) : null}
        {returnTo !== "/" ? (
          <p className="mt-3 text-xs text-stone-400">
            You will be returned to <span className="font-mono">{returnTo}</span> after signing in.
          </p>
        ) : null}
        <form className="mt-5 flex flex-col gap-4" onSubmit={submit}>
          <Field label="Email">
            <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
          </Field>
          <Field label="Password">
            <Input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
            />
          </Field>
          {error ? <p className="text-sm text-red-600">{error}</p> : null}
          <Button type="submit" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </Button>
        </form>
        <p className="mt-4 text-sm text-stone-500">
          New here?{" "}
          <a href="/register" className="font-medium text-brand hover:underline">
            Create an account
          </a>
        </p>
      </Card>
    </main>
  );
}
