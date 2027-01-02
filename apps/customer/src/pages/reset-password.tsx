/**
 * Reset password (iteration-14 §D43): consumes the emailed token
 * (?token=…) through resetPassword.
 */
import { useState } from "react";
import { Button, Card, Field, Input } from "@numo/ui";
import { Link, useSearch } from "@tanstack/react-router";
import { resetPasswordFn } from "../server/account";

export function ResetPasswordPage() {
  const search = useSearch({ strict: false }) as { token?: string };
  const token = typeof search.token === "string" ? search.token : "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    setError(null);
    const res = await resetPasswordFn({ data: { token, password } });
    setBusy(false);
    if (res.ok) setDone(true);
    else setError(res.message ?? "Reset failed — request a new link.");
  }

  return (
    <main className="mx-auto max-w-md px-4 py-12" data-testid="reset-password">
      <Card>
        <h1 className="font-display text-2xl text-ink">Choose a new password</h1>
        {!token ? (
          <>
            <p className="mt-3 text-sm text-ink-soft">This link is missing its reset token.</p>
            <p className="mt-3 text-sm">
              <Link to="/forgot-password" className="font-medium text-brand hover:underline">Request a new link</Link>
            </p>
          </>
        ) : done ? (
          <>
            <p className="mt-3 text-sm text-ink-soft">Your password has been changed.</p>
            <p className="mt-3 text-sm">
              <Link to="/sign-in" className="font-medium text-brand hover:underline">Sign in with your new password</Link>
            </p>
          </>
        ) : (
          <form className="mt-4 flex flex-col gap-4" onSubmit={submit}>
            <Field label="New password">
              <Input type="password" required minLength={10} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            <Field label="Confirm new password">
              <Input type="password" required minLength={10} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </Field>
            {error ? <p className="text-sm font-semibold text-brand">{error}</p> : null}
            <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Reset password"}</Button>
          </form>
        )}
      </Card>
    </main>
  );
}
