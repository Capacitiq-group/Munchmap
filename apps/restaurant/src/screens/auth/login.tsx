/**
 * Two-stage sign-in: password first, then the mandatory TOTP challenge (the
 * pending state rides in its own short-lived cookie between stages).
 *
 * Iteration 6: return-after-login — protected routes redirect here with
 * ?returnTo=<path>; after a successful sign-in the user continues to that
 * path (parseReturnTo guards against external/protocol-relative targets).
 */

import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Button, Field, Input } from "@munchmap/ui";
import { loginFn, verifyMfaFn } from "../../server/api.js";
import { authErrorMessage } from "../../lib/messages.js";
import { validateEmail } from "../../lib/validation.js";
import { DEFAULT_RETURN_TO, parseReturnTo } from "../../lib/routing.js";
import type { LoginOutcome } from "../../lib/api-types.js";
import { AuthShell, ErrorBanner, FormActions } from "./auth-shell.js";

export function LoginScreen({ returnTo }: { returnTo?: string }) {
  const navigate = useNavigate();
  const [stage, setStage] = useState<"password" | "totp">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Parsed once at mount — the validated internal path (never an external URL).
  const target = parseReturnTo(returnTo);

  function handleOutcome(outcome: LoginOutcome) {
    if (outcome.next === "mfa_required") {
      setStage("totp");
      setError(null);
      return;
    }
    const status = outcome.status ?? "unauthenticated";
    if (status === "active") {
      // Return-after-login: continue to where the user was heading; a
      // non-/app target falls back to the dashboard.
      void navigate({ to: target.startsWith("/app") ? target : DEFAULT_RETURN_TO });
    } else if (status === "suspended") void navigate({ to: "/app/dashboard" });
    else if (status === "no_restaurant_access") void navigate({ to: "/app/onboarding" });
    else if (status === "mfa_setup_required") void navigate({ to: "/auth/mfa-setup" });
    else if (status === "unverified") void navigate({ to: "/auth/verify-email" });
    else setError(authErrorMessage("unexpected"));
  }

  async function submitPassword(event: React.FormEvent) {
    event.preventDefault();
    const emailError = validateEmail(email);
    if (emailError) {
      setError(emailError);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await loginFn({ data: { email: email.trim(), password } });
      if (!res.ok) {
        setError(authErrorMessage(res.error.code));
        return;
      }
      handleOutcome(res.data);
    } catch {
      setError(authErrorMessage("unexpected"));
    } finally {
      setBusy(false);
    }
  }

  async function submitTotp(event: React.FormEvent) {
    event.preventDefault();
    if (!/^\d{6}$/.test(code.replace(/\s+/g, ""))) {
      setError("Enter the 6-digit code from your authenticator app.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await verifyMfaFn({ data: { code: code.replace(/\s+/g, "") } });
      if (!res.ok) {
        setError(authErrorMessage(res.error.code));
        return;
      }
      handleOutcome(res.data);
    } catch {
      setError(authErrorMessage("unexpected"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title={stage === "password" ? "Sign in" : "Two-factor check"}
      subtitle={
        stage === "password"
          ? "Sign in to manage your restaurant on MunchMap."
          : `Enter a current code from your authenticator app${email ? ` for ${email}` : ""}.`
      }
      footer={
        <p>
          New to MunchMap?{" "}
          <a href="/auth/register" className="font-medium text-brand dark:text-emerald-300">
            Register your restaurant
          </a>
        </p>
      }
    >
      {error ? <ErrorBanner message={error} /> : null}

      {stage === "password" ? (
        <form onSubmit={submitPassword} className="flex flex-col gap-4">
          <Field label="Email">
            <Input
              type="email"
              name="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@restaurant.co.za"
            />
          </Field>
          <Field label="Password">
            <Input
              type="password"
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <FormActions>
            <Button type="submit" disabled={busy}>
              {busy ? "Signing in…" : "Continue"}
            </Button>
            <a href="/auth/forgot-password" className="text-center text-sm text-stone-500 dark:text-stone-400">
              Forgot your password?
            </a>
          </FormActions>
        </form>
      ) : (
        <form onSubmit={submitTotp} className="flex flex-col gap-4">
          <Field label="Authenticator code">
            <Input
              inputMode="numeric"
              name="code"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="123456"
            />
          </Field>
          <FormActions>
            <Button type="submit" disabled={busy}>
              {busy ? "Checking…" : "Verify code"}
            </Button>
            <button
              type="button"
              className="text-center text-sm text-stone-500 dark:text-stone-400"
              onClick={() => {
                setStage("password");
                setCode("");
                setError(null);
              }}
            >
              Back to password
            </button>
          </FormActions>
        </form>
      )}
    </AuthShell>
  );
}
