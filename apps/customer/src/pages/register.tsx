import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Button, Card, Field, Input } from "@numo/ui";
import { registerCustomerFn } from "../server/register";
import { signIn } from "../lib/auth";

export function RegisterPage() {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [referralCode, setReferralCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const outcome = await registerCustomerFn({
        data: {
          name: name.trim(),
          email: email.trim(),
          password,
          passwordConfirm,
          ...(referralCode.trim() ? { referralCode: referralCode.trim().toLowerCase() } : {}),
        },
      });
      if (!outcome.ok) {
        setError(outcome.message ?? "Could not create the account.");
        return;
      }
      // Sign in immediately client-side (authWithPassword + localStorage).
      await signIn(email.trim(), password);
      void navigate({ to: "/" });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-md px-4 py-12">
      <Card>
        <h1 className="text-xl font-bold text-stone-800">Create your account</h1>
        <p className="mt-1 text-sm text-stone-500">
          Have a referral code? Codes are permanent — enter it below and the referrer is tagged at
          signup (server-side rules decide the welcome credit).
        </p>
        <form className="mt-5 flex flex-col gap-4" onSubmit={submit}>
          <Field label="Name">
            <Input required value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
          </Field>
          <Field label="Email">
            <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
          </Field>
          <Field label="Password">
            <Input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
            />
          </Field>
          <Field label="Confirm password">
            <Input
              type="password"
              required
              minLength={8}
              value={passwordConfirm}
              onChange={(e) => setPasswordConfirm(e.target.value)}
              autoComplete="new-password"
            />
          </Field>
          <Field label="Referral code (optional)">
            <Input
              value={referralCode}
              onChange={(e) => setReferralCode(e.target.value)}
              placeholder="e.g. mm7kx2p9"
              maxLength={16}
            />
          </Field>
          {error ? <p className="text-sm text-red-600">{error}</p> : null}
          <Button type="submit" disabled={busy}>
            {busy ? "Creating account…" : "Register"}
          </Button>
        </form>
        <p className="mt-4 text-sm text-stone-500">
          Already registered?{" "}
          <a href="/sign-in" className="font-medium text-[#FF4000] hover:underline">
            Sign in
          </a>
        </p>
      </Card>
    </main>
  );
}
