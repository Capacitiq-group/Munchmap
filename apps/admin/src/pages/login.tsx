import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Button, Card, Field, Input } from "@munchmap/ui";
import { signInStaff, signOut, toStaffUser } from "../lib/auth";

export function LoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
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
      void navigate({ to: "/" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-md px-4 py-16">
      <Card>
        <h1 className="text-xl font-bold text-stone-800">Staff sign-in</h1>
        <p className="mt-1 text-sm text-stone-500">
          Platform staff only (account_type = staff, verified server-side on every operation).
        </p>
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
