/**
 * Restaurant registration: creates the user (account_type=restaurant), a
 * draft restaurant with an owner membership, and emails a verification link.
 */

import { useState } from "react";
import { Button, Field, Input } from "@numo/ui";
import { registerFn } from "../../server/api.js";
import { authErrorMessage } from "../../lib/messages.js";
import { validateRegisterForm, type FieldErrors, type RegisterFormValues } from "../../lib/validation.js";
import { AuthShell, ErrorBanner, FormActions, SuccessBanner } from "./auth-shell.js";

const EMPTY: RegisterFormValues = {
  name: "",
  restaurantName: "",
  email: "",
  password: "",
  passwordConfirm: "",
};

export function RegisterScreen() {
  const [values, setValues] = useState<RegisterFormValues>(EMPTY);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [registeredEmail, setRegisteredEmail] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function update<K extends keyof RegisterFormValues>(key: K, value: string) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const errors = validateRegisterForm(values);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    setBusy(true);
    setError(null);
    try {
      const res = await registerFn({ data: { ...values, email: values.email.trim() } });
      if (!res.ok) {
        setError(authErrorMessage(res.error.code));
        return;
      }
      setRegisteredEmail(res.data.email);
    } catch {
      setError(authErrorMessage("unexpected"));
    } finally {
      setBusy(false);
    }
  }

  if (registeredEmail) {
    return (
      <AuthShell title="Check your inbox">
        <SuccessBanner message={`We sent a verification link to ${registeredEmail}. The link is valid for 24 hours.`} />
        <p className="text-sm text-stone-600 dark:text-stone-300">
          Once your email is confirmed you can sign in and set up your restaurant.
        </p>
        <FormActions>
          <a
            href="/auth/verify-email"
            className="text-center text-sm font-medium text-[#FF4000] dark:text-emerald-300"
          >
            Already confirmed? Go to sign-in
          </a>
        </FormActions>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Register your restaurant"
      subtitle="One account for your team, menu and orders."
      footer={
        <p>
          Already registered?{" "}
          <a href="/auth/login" className="font-medium text-[#FF4000] dark:text-emerald-300">
            Sign in
          </a>
        </p>
      }
    >
      {error ? <ErrorBanner message={error} /> : null}
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label="Your name" error={fieldErrors.name}>
          <Input
            name="name"
            autoComplete="name"
            value={values.name}
            onChange={(e) => update("name", e.target.value)}
            placeholder="Thandi Mokoena"
          />
        </Field>
        <Field label="Restaurant name" error={fieldErrors.restaurantName}>
          <Input
            name="restaurantName"
            value={values.restaurantName}
            onChange={(e) => update("restaurantName", e.target.value)}
            placeholder="The Happy Spork"
          />
        </Field>
        <Field label="Email" error={fieldErrors.email}>
          <Input
            type="email"
            name="email"
            autoComplete="email"
            value={values.email}
            onChange={(e) => update("email", e.target.value)}
            placeholder="you@restaurant.co.za"
          />
        </Field>
        <Field label="Password" error={fieldErrors.password}>
          <Input
            type="password"
            name="password"
            autoComplete="new-password"
            value={values.password}
            onChange={(e) => update("password", e.target.value)}
          />
          <span className="mt-1 block text-xs text-stone-500 dark:text-stone-400">
            At least 10 characters with a number and a letter.
          </span>
        </Field>
        <Field label="Confirm password" error={fieldErrors.passwordConfirm}>
          <Input
            type="password"
            name="passwordConfirm"
            autoComplete="new-password"
            value={values.passwordConfirm}
            onChange={(e) => update("passwordConfirm", e.target.value)}
          />
        </Field>
        <FormActions>
          <Button type="submit" disabled={busy}>
            {busy ? "Creating account…" : "Create account"}
          </Button>
        </FormActions>
      </form>
    </AuthShell>
  );
}
