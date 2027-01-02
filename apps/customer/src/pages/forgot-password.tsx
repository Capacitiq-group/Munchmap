/**
 * Forgot password (iteration-14 §D42): thin UI over requestPasswordReset —
 * always reports success (never reveals whether the account exists).
 */
import { useState } from "react";
import { Button, Card, Field, Input } from "@numo/ui";
import { Link } from "@tanstack/react-router";
import { requestPasswordResetFn } from "../server/account";

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    await requestPasswordResetFn({ data: { email: email.trim() } });
    setBusy(false);
    setSent(true);
  }

  return (
    <main className="mx-auto max-w-md px-4 py-12" data-testid="forgot-password">
      <Card>
        <h1 className="font-display text-2xl text-ink">Forgot your password?</h1>
        {sent ? (
          <>
            <p className="mt-3 text-sm text-ink-soft">
              If an account exists for <strong>{email}</strong>, a reset link is on its way. The link
              works for a limited time and can be used once.
            </p>
            <p className="mt-3 text-sm">
              <Link to="/sign-in" className="font-medium text-brand hover:underline">Back to sign in</Link>
            </p>
          </>
        ) : (
          <>
            <p className="mt-1 text-sm text-ink-soft">Enter your email and we will send a reset link.</p>
            <form className="mt-4 flex flex-col gap-4" onSubmit={submit}>
              <Field label="Email">
                <Input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  data-testid="forgot-email"
                />
              </Field>
              <Button type="submit" disabled={busy} data-testid="forgot-submit">
                {busy ? "Sending…" : "Send reset link"}
              </Button>
            </form>
            <p className="mt-4 text-sm">
              <Link to="/sign-in" className="font-medium text-brand hover:underline">Back to sign in</Link>
            </p>
          </>
        )}
      </Card>
    </main>
  );
}
