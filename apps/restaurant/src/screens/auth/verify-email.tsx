/**
 * Email verification: with ?token= the route loader auto-confirms and the
 * page reports the outcome; without a token it shows the resend form.
 */

import { useState } from "react";
import { Button, Field, Input } from "@munchmap/ui";
import { resendVerificationFn } from "../../server/api.js";
import { authErrorMessage } from "../../lib/messages.js";
import { validateEmail, type FieldErrors } from "../../lib/validation.js";
import type { ApiResult } from "../../lib/api-types.js";
import { AuthShell, ErrorBanner, FormActions, SuccessBanner } from "./auth-shell.js";

export interface VerifyEmailScreenProps {
  token: string | null;
  result: ApiResult<{ verified: true }> | null;
}

export function VerifyEmailScreen({ token, result }: VerifyEmailScreenProps) {
  const [email, setEmail] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submitResend(event: React.FormEvent) {
    event.preventDefault();
    const emailError = validateEmail(email);
    setErrors(emailError ? { email: emailError } : {});
    if (emailError) return;
    setBusy(true);
    try {
      await resendVerificationFn({ data: { email: email.trim() } });
      setSent(true);
    } catch {
      setSent(true); // neutral on failure too — never reveals account state
    } finally {
      setBusy(false);
    }
  }

  if (token && result?.ok) {
    return (
      <AuthShell title="Email confirmed" subtitle="Your MunchMap account is verified.">
        <SuccessBanner message="Your email address is confirmed." />
        <p className="text-sm text-stone-600 dark:text-stone-300">
          You can sign in now. Two-factor setup follows your first sign-in.
        </p>
        <FormActions>
          <a
            href="/auth/login"
            className="inline-flex w-full items-center justify-center rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-dark"
          >
            Go to sign-in
          </a>
        </FormActions>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Verify your email"
      subtitle="Confirm your email address to activate your restaurant account."
      footer={
        <p>
          Need a new link? Enter your email below.{" "}
          <a href="/auth/login" className="font-medium text-brand dark:text-emerald-300">
            Back to sign-in
          </a>
        </p>
      }
    >
      {token && result && !result.ok ? (
        <ErrorBanner message={authErrorMessage(result.error.code)} />
      ) : null}

      {sent ? (
        <SuccessBanner message="If that email belongs to an unverified account, a fresh verification link is on its way." />
      ) : (
        <form onSubmit={submitResend} className="flex flex-col gap-4" noValidate>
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
              {busy ? "Sending…" : "Send verification link"}
            </Button>
          </FormActions>
        </form>
      )}
    </AuthShell>
  );
}
