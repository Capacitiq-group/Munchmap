/**
 * Forgot password: requests a reset email. The response is neutral whether
 * or not the account exists.
 */

import { useState } from "react";
import { Button, Field, Input } from "@numo/ui";
import { forgotPasswordFn } from "../../server/api.js";
import { authErrorMessage } from "../../lib/messages.js";
import { validateEmail, type FieldErrors } from "../../lib/validation.js";
import { AuthShell, ErrorBanner, FormActions, SuccessBanner } from "./auth-shell.js";

export function ForgotPasswordScreen() {
  const [email, setEmail] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const emailError = validateEmail(email);
    setErrors(emailError ? { email: emailError } : {});
    if (emailError) return;
    setBusy(true);
    setError(null);
    try {
      const res = await forgotPasswordFn({ data: { email: email.trim() } });
      if (!res.ok) {
        setError(authErrorMessage(res.error.code));
        return;
      }
      setSent(true);
    } catch {
      setError(authErrorMessage("unexpected"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title="Forgot your password?"
      subtitle="We'll email you a reset link valid for 24 hours."
      footer={
        <p>
          Remembered it?{" "}
          <a href="/auth/login" className="font-medium text-[#FF4000] dark:text-emerald-300">
            Back to sign-in
          </a>
        </p>
      }
    >
      {error ? <ErrorBanner message={error} /> : null}
      {sent ? (
        <SuccessBanner message="If an account exists for that email, a password-reset link is on its way." />
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <Field label="Email" error={errors.email}>
            <Input
              type="email"
              name="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@restaurant.co.za"
            />
          </Field>
          <FormActions>
            <Button type="submit" disabled={busy}>
              {busy ? "Sending…" : "Send reset link"}
            </Button>
          </FormActions>
        </form>
      )}
    </AuthShell>
  );
}
