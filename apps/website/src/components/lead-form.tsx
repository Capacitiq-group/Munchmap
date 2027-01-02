/**
 * Shared marketing-form component: one client component parameterised by the
 * form id (waitlist | for-restaurants | contact) + field set. Submits to the
 * single createLeadFn server function (rate limit, duplicate suppression and
 * the consent rule all live server-side).
 */
import { useState } from "react";
import type { FormEvent } from "react";
import { createLeadFn, type LeadOutcome } from "../server/leads";
import { leadTypeForForm, type LeadFormId } from "../lib/leads";
import { SA_CUISINE_NAMES } from "../lib/sa-cuisines";

export type LeadFieldKey = "name" | "email" | "phone" | "restaurant_name" | "area" | "subject" | "message";

export interface LeadFormProps {
  form: LeadFormId;
  fields: LeadFieldKey[];
  /** Where the visitor came from (stored in website_leads.source, max 40). */
  source: string;
  submitLabel: string;
  consentLabel: string;
  showRoleSelect?: boolean;
  showCuisines?: boolean;
}

const FIELD_LABELS: Record<LeadFieldKey, string> = {
  name: "Your name",
  email: "Email address",
  phone: "Phone (optional)",
  restaurant_name: "Restaurant name",
  area: "Area / suburb",
  subject: "Subject",
  message: "Message",
};

const REQUIRED_FIELDS: Set<LeadFieldKey> = new Set(["name", "email"]);

const CONTACT_ROLES = ["Customer", "Restaurant owner", "Journalist", "Investor", "Other"] as const;

export function LeadForm({ form, fields, source, submitLabel, consentLabel, showRoleSelect, showCuisines }: LeadFormProps) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [cuisines, setCuisines] = useState<string[]>([]);
  const [role, setRole] = useState<string>(CONTACT_ROLES[0]);
  const [consent, setConsent] = useState(false);
  const [clientError, setClientError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<LeadOutcome | null>(null);

  function set(key: string, value: string) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setClientError(null);
    const missing = fields.filter((f) => REQUIRED_FIELDS.has(f) && !(values[f] ?? "").trim());
    if (missing.length > 0) {
      setClientError(`${FIELD_LABELS[missing[0]!]} is required.`);
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test((values.email ?? "").trim())) {
      setClientError("Enter a valid email address.");
      return;
    }
    if (!consent) {
      setClientError("Please tick the consent box so we can reply.");
      return;
    }
    // Subject + role fold into the stored message (website_leads has no
    // separate subject column); plain message text stays last.
    const messageParts: string[] = [];
    if (showRoleSelect && role !== CONTACT_ROLES[0]) messageParts.push(`Role: ${role}`);
    if ((values.subject ?? "").trim()) messageParts.push(`Subject: ${(values.subject ?? "").trim()}`);
    if ((values.message ?? "").trim()) messageParts.push((values.message ?? "").trim());

    setBusy(true);
    try {
      const result = await createLeadFn({
        data: {
          form,
          name: values.name,
          email: values.email,
          ...(values.phone ? { phone: values.phone } : {}),
          ...(values.restaurant_name ? { restaurant_name: values.restaurant_name } : {}),
          ...(values.area ? { area: values.area } : {}),
          ...(showCuisines && cuisines.length > 0 ? { cuisines } : {}),
          ...(messageParts.length > 0 ? { message: messageParts.join("\n") } : {}),
          consent,
          source: source.slice(0, 40),
        },
      });
      setOutcome(result);
    } catch (err) {
      setOutcome({
        ok: false,
        code: "network",
        message: err instanceof Error ? err.message : "Could not submit — please try again.",
      });
    } finally {
      setBusy(false);
    }
  }

  if (outcome?.ok) {
    return (
      <div
        data-lead-success="true"
        className="rounded-xl border border-green-200 bg-green-50 p-6 text-sm text-green-800"
        role="status"
      >
        {outcome.message ?? "Thanks — our team will be in touch soon."}
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="grid gap-4" data-lead-form={form}>
      {fields.map((field) => {
        const isTextarea = field === "message";
        const required = REQUIRED_FIELDS.has(field);
        return (
          <label key={field} className="block text-sm">
            <span className="mb-1 block font-medium text-ink-deep">
              {FIELD_LABELS[field]}
              {required ? <span className="text-red-600"> *</span> : null}
            </span>
            {isTextarea ? (
              <textarea
                value={values[field] ?? ""}
                onChange={(e) => set(field, e.target.value)}
                rows={5}
                maxLength={2000}
                className="w-full rounded-lg border border-line-strong px-3 py-2 text-sm outline-none focus:border-brand-dark focus:ring-1 focus:ring-brand-dark"
              />
            ) : (
              <input
                type={field === "email" ? "email" : "text"}
                value={values[field] ?? ""}
                onChange={(e) => set(field, e.target.value)}
                required={required}
                maxLength={field === "restaurant_name" ? 160 : 120}
                className="w-full rounded-lg border border-line-strong px-3 py-2 text-sm outline-none focus:border-brand-dark focus:ring-1 focus:ring-brand-dark"
              />
            )}
          </label>
        );
      })}

      {showCuisines ? (
        <fieldset className="text-sm">
          <legend className="mb-1 font-medium text-ink-deep">Cuisines you serve (optional)</legend>
          <div className="mt-1 flex flex-wrap gap-2">
            {SA_CUISINE_NAMES.map((name) => {
              const checked = cuisines.includes(name);
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={checked}
                  onClick={() =>
                    setCuisines((prev) =>
                      checked ? prev.filter((c) => c !== name) : [...prev, name],
                    )
                  }
                  className={`rounded-full border px-3 py-1.5 text-xs transition ${
                    checked
                      ? "border-brand bg-brand text-white"
                      : "border-line-strong bg-white text-ink-deep hover:border-brand"
                  }`}
                >
                  {name}
                </button>
              );
            })}
          </div>
        </fieldset>
      ) : null}

      {showRoleSelect ? (
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-ink-deep">I am a…</span>
          <select
            value={role}
            onChange={(e) => setRole(e.target.value)}
            className="w-full rounded-lg border border-line-strong px-3 py-2 text-sm outline-none focus:border-brand-dark focus:ring-1 focus:ring-brand-dark"
          >
            {CONTACT_ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      <label className="flex items-start gap-3 text-sm" data-consent={form}>
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
          className="mt-0.5 h-4 w-4"
        />
        <span className="text-ink-soft-2">{consentLabel}</span>
      </label>

      {clientError ? (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
          {clientError}
        </p>
      ) : null}
      {outcome && !outcome.ok ? (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
          {outcome.message ?? outcome.code}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={busy}
        className="inline-flex items-center justify-center rounded-lg bg-brand px-5 py-2.5 text-sm font-medium text-white hover:bg-brand-dark disabled:bg-line-strong disabled:cursor-not-allowed"
      >
        {busy ? "Sending…" : submitLabel}
      </button>
    </form>
  );
}
