/**
 * Password reset completion: bound to the emailed HMAC token (which is
 * validated against the account's `updated` timestamp, so a token dies as
 * soon as the password changes).
 */

import { useState } from "react";
import { Button, Field, Input } from "@munchmap/ui";
import { resetPasswordFn } from "../../server/api.js";
import { authErrorMessage } from "../../lib/messages.js";
import { validateResetForm, type FieldErrors } from "../../lib/validation.js";
import { AuthShell, ErrorBanner, FormActions, SuccessBanner } from "./auth-shell.js";

export function ResetPasswordScreen({ token }: { token: string }) {
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const validation = validateResetForm(password, passwordConfirm);
    setErrors(validation);
    if (Object.keys(validation).length > 0) return;
    setBusy(true);
    setError(null);
    try {
      const res = await resetPasswordFn({ data: { token, password, passwordConfirm } });
      if (!res.ok) {
        setError(authErrorMessage(res.error.code));
        return;
      }
      setDone(true);
    } catch {
      setError(authErrorMessage("unexpected"));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <AuthShell title="Password updated" subtitle="Your password has been changed.">
        <SuccessBanner message="Your new password is active. Any existing sessions remain open until they expire." />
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
    <AuthShell title="Choose a new password" subtitle="At least 10 characters with a number and a letter.">
      {error ? <ErrorBanner message={error} /> : null}
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label="New password" error={errors.password}>
          <Input
            type="password"
            name="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <Field label="Confirm new password" error={errors.passwordConfirm}>
          <Input
            type="password"
            name="passwordConfirm"
            autoComplete="new-password"
            value={passwordConfirm}
            onChange={(e) => setPasswordConfirm(e.target.value)}
          />
        </Field>
        <FormActions>
          <Button type="submit" disabled={busy}>
            {busy ? "Updating…" : "Update password"}
          </Button>
        </FormActions>
      </form>
    </AuthShell>
  );
}
