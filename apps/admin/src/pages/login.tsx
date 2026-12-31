import { useState } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import type { AuthRecord } from "pocketbase";
import { Button, Card, Field, Input } from "@munchmap/ui";
import { getPb } from "../lib/pocketbase";
import { signInStaff, signOut, toStaffUser } from "../lib/auth";
import { staffMfaRequiredFn, verifyStaffMfaFn, type ActionResult } from "../server/actions";

/** Safe returnTo: only same-app absolute paths ("/…") are honoured. */
function safeReturnTo(raw: unknown): string {
  const value = typeof raw === "string" ? raw : "";
  return value.startsWith("/") && !value.startsWith("//") ? value : "/";
}

/**
 * Staff sign-in, in two steps:
 *  1. credentials (PocketBase authWithPassword; account_type = staff checked
 *     client-side for UX and re-verified server-side on every server function)
 *  2. TOTP MFA challenge when the staff user has an active restaurant_mfa
 *     enrolment. The PB token is held OUT of localStorage until the code is
 *     verified server-side, so an un-challenged session cannot call any
 *     privileged server function (the token only re-enters the auth store
 *     after a verified code).
 */
interface PendingMfa {
  token: string;
  record: AuthRecord;
  email: string;
}

export function LoginPage() {
  const navigate = useNavigate();
  // returnTo (redirect back after sign-in) + notice (session-expired mapping)
  // arrive as search params from the SignInPrompt / staff-error redirects.
  const search = useSearch({ strict: false }) as { returnTo?: string; notice?: string };
  const returnTo = safeReturnTo(search.returnTo);
  const sessionExpired = search.notice === "session_expired";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pendingMfa, setPendingMfa] = useState<PendingMfa | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const auth = await signInStaff(email.trim(), password);
      const staff = toStaffUser(auth.record);
      // Client-side fast check; the server-side guard re-verifies on every
      // server function call (authoritative).
      if (!staff || staff.accountType !== "staff") {
        signOut();
        setError("This console is restricted to MunchMap platform staff.");
        return;
      }
      const mfa = await staffMfaRequiredFn({ data: { token: auth.token } });
      if (mfa.mfaRequired) {
        // Step 2: hold the token in component state only — clear the store
        // so a reload cannot resume the session before the challenge passes.
        setPendingMfa({ token: auth.token, record: auth.record, email: staff.email });
        getPb().authStore.clear();
        setMfaCode("");
        return;
      }
      void navigate({ to: returnTo });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  }

  async function submitMfa(e: React.FormEvent) {
    e.preventDefault();
    if (!pendingMfa) return;
    setBusy(true);
    setError(null);
    try {
      const result: ActionResult = await verifyStaffMfaFn({
        data: { token: pendingMfa.token, code: mfaCode.trim() },
      });
      if (!result.ok) {
        setError(result.message ?? result.code ?? "Verification failed.");
        return;
      }
      // Challenge passed — release the token into the session store.
      getPb().authStore.save(pendingMfa.token, pendingMfa.record);
      setPendingMfa(null);
      setMfaCode("");
      void navigate({ to: returnTo });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification failed.");
    } finally {
      setBusy(false);
    }
  }

  if (pendingMfa) {
    return (
      <main className="mx-auto max-w-md px-4 py-16">
        <Card>
          <h1 className="text-xl font-bold text-stone-800">Two-factor verification</h1>
          <p className="mt-1 text-sm text-stone-500">
            Enter the 6-digit code from your authenticator app for{" "}
            <span className="font-medium text-stone-700">{pendingMfa.email}</span>.
          </p>
          <form className="mt-5 flex flex-col gap-4" onSubmit={submitMfa}>
            <Field label="Authenticator code">
              <Input
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                required
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value.replace(/[^0-9]/g, ""))}
                autoComplete="one-time-code"
                className="text-center font-mono text-lg tracking-widest"
              />
            </Field>
            {error ? <p className="text-sm text-red-600">{error}</p> : null}
            <Button type="submit" disabled={busy || mfaCode.length !== 6}>
              {busy ? "Verifying…" : "Verify code"}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setPendingMfa(null);
                setMfaCode("");
                setError(null);
              }}
            >
              Back to sign-in
            </Button>
          </form>
        </Card>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-md px-4 py-16">
      <Card>
        <h1 className="text-xl font-bold text-stone-800">Staff sign-in</h1>
        <p className="mt-1 text-sm text-stone-500">
          Platform staff only (account_type = staff, verified server-side on every operation). Accounts with MFA
          enrolment complete a TOTP challenge after sign-in.
        </p>
        {sessionExpired ? (
          <div className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
            Your session expired — sign in again to continue{returnTo !== "/" ? ` (you will be returned to ${returnTo})` : ""}.
          </div>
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
      </Card>
    </main>
  );
}
