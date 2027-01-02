/**
 * Account security (iteration-14 §D44): optional TOTP MFA for customers —
 * enrol (QR/manual key + code), or disable behind a password check. Not
 * forced at login (§D44 requirement).
 */
import { useEffect, useState } from "react";
import { Button, Card, Field, Input } from "@numo/ui";
import { AuthGate } from "../components/auth-gate";
import { currentCustomerToken } from "../lib/auth";
import { mfaSetupStartFn, mfaSetupConfirmFn, mfaDisableFn, mfaStatusFn } from "../server/account";

export function AccountSecurityPage() {
  const token = currentCustomerToken();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [setup, setSetup] = useState<{ secret: string; handle: string; qrDataUrl: string } | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    mfaStatusFn({ data: { token } }).then((r) => setEnabled(r.enabled)).catch(() => setEnabled(false));
  }, [token, done]);

  if (!token) return <AuthGate currentPath="/account/security" />;

  async function startEnrol() {
    setBusy(true);
    setError(null);
    try {
      const res = await mfaSetupStartFn({ data: { token: token! } });
      if (res && typeof res === "object" && "secret" in res) setSetup(res as { secret: string; handle: string; qrDataUrl: string });
      else setError("Could not start enrolment.");
    } catch {
      setError("Could not start enrolment.");
    }
    setBusy(false);
  }

  async function confirmEnrol() {
    if (!setup) return;
    setBusy(true);
    setError(null);
    const res = await mfaSetupConfirmFn({ data: { token: token!, handle: setup.handle, code: code.replace(/\s/g, "") } });
    setBusy(false);
    if (res && typeof res === "object" && "replaced" in res) {
      setSetup(null);
      setCode("");
      setDone("Two-factor authentication is now on for your account.");
      setEnabled(true);
    } else {
      setError("That code did not verify — check your authenticator and try again.");
    }
  }

  async function disable() {
    setBusy(true);
    setError(null);
    const res = await mfaDisableFn({ data: { token: token!, password } });
    setBusy(false);
    if (res.ok) {
      setPassword("");
      setEnabled(false);
      setDone("Two-factor authentication is off.");
    } else {
      setError(res.message ?? "Could not disable.");
    }
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-10" data-testid="account-security">
      <h1 className="font-display text-2xl text-ink">Account security</h1>
      <p className="mt-1 text-sm text-ink-soft">
        Add an authenticator app for a one-time code at sign-in. Optional for customer accounts — not required at login.
      </p>
      {done ? <p className="mt-3 rounded-lg bg-green-50 px-3 py-2 text-sm font-semibold text-green-600">{done}</p> : null}
      <Card className="mt-4">
        {enabled === null ? (
          <p className="text-sm text-ink-mute">Loading…</p>
        ) : enabled ? (
          <>
            <p className="text-sm font-semibold text-ink">Two-factor authentication is <span className="text-green-600">ON</span>.</p>
            <p className="mt-1 text-sm text-ink-soft">Enter your password to turn it off.</p>
            <form
              className="mt-3 flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                void disable();
              }}
            >
              <Field label="Your password">
                <Input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </Field>
              <Button type="submit" variant="danger" disabled={busy} data-testid="mfa-disable">
                {busy ? "Working…" : "Turn off two-factor"}
              </Button>
            </form>
          </>
        ) : setup ? (
          <>
            <p className="text-sm font-semibold text-ink">Scan the QR code, or enter the key manually.</p>
            {setup.qrDataUrl ? <img src={setup.qrDataUrl} alt="Authenticator QR code" className="mt-3 h-48 w-48" /> : null}
            <p className="mt-2 font-mono text-sm text-ink">{setup.secret.replace(/(.{4})/g, "$1 ").trim()}</p>
            <form
              className="mt-4 flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                void confirmEnrol();
              }}
            >
              <Field label="Enter a code from your authenticator">
                <Input inputMode="numeric" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value)} data-testid="mfa-code" />
              </Field>
              <Button type="submit" disabled={busy}>{busy ? "Verifying…" : "Confirm enrolment"}</Button>
            </form>
          </>
        ) : (
          <>
            <p className="text-sm font-semibold text-ink">Two-factor authentication is <span className="text-ink-soft">OFF</span>.</p>
            <Button className="mt-3" onClick={() => void startEnrol()} disabled={busy} data-testid="mfa-start">
              {busy ? "Working…" : "Set up authenticator"}
            </Button>
          </>
        )}
        {error ? <p className="mt-3 text-sm font-semibold text-brand">{error}</p> : null}
      </Card>
    </main>
  );
}
