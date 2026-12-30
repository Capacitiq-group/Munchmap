/**
 * TOTP enrolment: shows the QR code + manual key, verifies a live code, and
 * supports replacing an active enrolment behind a password confirmation.
 */

import { useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { Button, Field, Input, StatusBadge } from "@munchmap/ui";
import { mfaSetupConfirmFn, mfaSetupStartFn } from "../../server/api.js";
import { authErrorMessage } from "../../lib/messages.js";
import { validateMfaCode } from "../../lib/validation.js";
import type { MfaSetupStartDto } from "../../lib/api-types.js";
import { AuthShell, ErrorBanner, FormActions, SuccessBanner } from "./auth-shell.js";

type Step = "starting" | "password" | "qr" | "confirming" | "done";

function formatSecret(secret: string): string {
  return secret.replace(/(.{4})/g, "$1 ").trim();
}

export function MfaSetupScreen() {
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>("starting");
  const [setup, setSetup] = useState<MfaSetupStartDto | null>(null);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const start = useCallback(async (replacePassword?: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await mfaSetupStartFn({ data: { password: replacePassword } });
      if (!res.ok) {
        if (res.error.code === "mfa_already_setup") {
          setStep("password");
          return;
        }
        setError(authErrorMessage(res.error.code));
        return;
      }
      setSetup(res.data);
      setStep("qr");
    } catch {
      setError(authErrorMessage("unexpected"));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void start();
  }, [start]);

  async function submitPassword(event: React.FormEvent) {
    event.preventDefault();
    if (!password) {
      setError("Enter your password to replace your current authenticator.");
      return;
    }
    await start(password);
  }

  async function submitConfirm(event: React.FormEvent) {
    event.preventDefault();
    if (!setup) return;
    const codeError = validateMfaCode(code);
    if (codeError) {
      setError(codeError);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await mfaSetupConfirmFn({ data: { handle: setup.handle, code: code.replace(/\s+/g, "") } });
      if (!res.ok) {
        setError(authErrorMessage(res.error.code));
        return;
      }
      setStep("done");
    } catch {
      setError(authErrorMessage("unexpected"));
    } finally {
      setBusy(false);
    }
  }

  if (step === "starting") {
    return (
      <AuthShell title="Two-factor setup" subtitle="Preparing your authenticator enrolment…">
        <p className="text-sm text-stone-500 dark:text-stone-400">Loading…</p>
      </AuthShell>
    );
  }

  if (step === "password") {
    return (
      <AuthShell
        title="Replace authenticator"
        subtitle="An authenticator is already enrolled. Confirm your password to replace it — this prevents a stolen session from moving your MFA."
      >
        {error ? <ErrorBanner message={error} /> : null}
        <form onSubmit={submitPassword} className="flex flex-col gap-4">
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
              {busy ? "Checking…" : "Confirm password"}
            </Button>
          </FormActions>
        </form>
      </AuthShell>
    );
  }

  if (step === "done") {
    return (
      <AuthShell title="Two-factor enabled" subtitle="Your account now requires an authenticator code at sign-in.">
        <SuccessBanner message="Authenticator enrolment complete." />
        <FormActions>
          <Button type="button" onClick={() => void navigate({ to: "/app/dashboard" })}>
            Go to dashboard
          </Button>
        </FormActions>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Set up your authenticator"
      subtitle={
        setup?.replacing
          ? "Scan the new code — confirming replaces your previous enrolment."
          : "Scan the QR code with your authenticator app, or enter the key manually."
      }
    >
      {error ? <ErrorBanner message={error} /> : null}
      {setup ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col items-center gap-2">
            <img src={setup.qrDataUrl} alt="Authenticator QR code" width={240} height={240} className="rounded-lg border border-stone-200 dark:border-stone-700" />
            {setup.replacing ? <StatusBadge status="replacing" /> : null}
          </div>
          <div className="rounded-lg border border-stone-200 bg-stone-50 p-3 text-center dark:border-stone-700 dark:bg-stone-800">
            <p className="text-xs font-medium uppercase tracking-wide text-stone-500 dark:text-stone-400">Manual key</p>
            <code className="mt-1 block break-all font-mono text-sm text-stone-800 dark:text-stone-200">
              {formatSecret(setup.secret)}
            </code>
          </div>
          <form onSubmit={submitConfirm} className="flex flex-col gap-4">
            <Field label="Verify a code">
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
                {busy ? "Verifying…" : "Confirm enrolment"}
              </Button>
            </FormActions>
          </form>
        </div>
      ) : (
        <p className="text-sm text-stone-500 dark:text-stone-400">Loading…</p>
      )}
    </AuthShell>
  );
}
