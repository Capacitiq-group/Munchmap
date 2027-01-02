/**
 * Billing (iteration 3 + iteration 6): current subscription state (trial
 * countdown, billing state with the right warnings, orders-disabled banner,
 * current period end), the mock payment-method form (real Paystack vaulting
 * is deferred — the server records a mock marker only) and the
 * Growth/Business plans shown as "Coming — not purchasable".
 *
 * Iteration 6: PILOT WAIVER — no subscription rows are created for pilot
 * restaurants, so the banner below states that plainly, and the "Renew
 * manually (test)" button is owner-only + disabled with an honest tooltip.
 * The real renewal action lives in the admin app; the wired server fn
 * surfaces that as an explicit admin_only error.
 */

import { useState } from "react";
import { SUBSCRIPTION_PLANS } from "@numo/types";
import { billingOverviewFn, requestManualRenewalFn, savePaymentMethodFn } from "../../server/billing.js";
import { Button, Card, Money, StatusBadge } from "@numo/ui";

function describeError(error: { code: string; details?: Record<string, string>; message?: string }): string {
  if (error.message) return error.message;
  if (error.details) return Object.values(error.details).join(" ");
  return `Something went wrong (${error.code}).`;
}
import type { BillingOverviewDto } from "../../lib/api-types.js";

function daysUntil(dateIso: string | null, now = Date.now()): number | null {
  if (!dateIso) return null;
  const target = new Date(dateIso).getTime();
  if (!Number.isFinite(target)) return null;
  return Math.max(0, Math.ceil((target - now) / (24 * 60 * 60 * 1000)));
}

function formatDate(dateIso: string | null): string {
  return dateIso ? dateIso.slice(0, 10) : "—";
}

const STATE_MESSAGES: Record<string, { tone: "info" | "warn" | "bad"; text: string }> = {
  trial: { tone: "info", text: "30-day free trial running — every feature is available." },
  active: { tone: "info", text: "Subscription active — thank you." },
  past_due: {
    tone: "warn",
    text: "Your last payment failed. Update your card below — orders keep flowing during the grace window.",
  },
  grace: {
    tone: "warn",
    text: "You're in the 7-day grace window after a failed payment. New orders pause when it ends.",
  },
  cancelled: {
    tone: "warn",
    text: "Cancelled — you keep access until the end of the paid period; history stays readable.",
  },
  expired: { tone: "bad", text: "Subscription expired — new orders are paused until payment succeeds." },
};

export function BillingScreen({ overview }: { overview: BillingOverviewDto | null }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [renewalError, setRenewalError] = useState<string | null>(null);
  const [cardholder, setCardholder] = useState("");
  const [cardNumber, setCardNumber] = useState("");
  const [expiry, setExpiry] = useState("");
  const [paymentMethod, setPaymentMethod] = useState(overview?.paymentMethod ?? null);

  if (!overview) {
    return (
      <section>
        <h1 className="text-xl font-semibold text-ink dark:text-wash-2">Billing</h1>
        <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">
          Billing could not be loaded — refresh the page.
        </p>
      </section>
    );
  }

  const subscription = overview.subscription;
  const state = subscription ? STATE_MESSAGES[subscription.status] ?? null : null;
  const trialDaysLeft = subscription ? daysUntil(subscription.trialEndsAt) : null;
  const graceDaysLeft = subscription ? daysUntil(subscription.graceEndsAt) : null;

  const currentPlan = SUBSCRIPTION_PLANS.find((plan) => plan.id === "starter")!;
  const comingPlans = SUBSCRIPTION_PLANS.filter((plan) => plan.id !== "starter" && plan.id !== "enterprise");

  async function handleSaveCard() {
    const last4 = cardNumber.replace(/\D/g, "").slice(-4);
    setError(null);
    setNotice(null);
    if (last4.length !== 4) {
      setError("Enter a card number — only the last four digits are stored (mock).");
      return;
    }
    setSaving(true);
    const result = await savePaymentMethodFn({
      data: {
        last4,
        cardholderName: cardholder,
        expiryMonth: expiry.split("/")[0]?.trim() ?? "",
        expiryYear: expiry.split("/")[1]?.trim() ?? "",
      },
    });
    setSaving(false);
    if (!result.ok) {
      setError(describeError(result.error));
      return;
    }
    setPaymentMethod({ masked: result.data.masked, mock: true });
    setCardNumber("");
    setNotice(`Card ${result.data.masked} saved (mock Paystack — real vaulting is deferred).`);
    void billingOverviewFn();
  }

  return (
    <section>
      <h1 className="text-xl font-semibold text-ink dark:text-wash-2">Billing</h1>
      <p className="mt-1 text-sm text-ink-soft dark:text-ink-mute">
        {overview.organisationName ? `Organisation: ${overview.organisationName}` : "Subscription for your organisation"} ·
        monthly in advance
      </p>

      {/* PILOT WAIVER (iteration 6): pilot restaurants never get subscription
          rows — say so plainly instead of showing an empty billing state. */}
      <div className="mt-4 rounded-lg border-2 border-emerald-600 bg-emerald-50 px-4 py-3 dark:border-lime-700 dark:bg-emerald-900/20">
        <p className="text-base font-semibold text-emerald-900 dark:text-emerald-200">
          Pilot waiver active — no subscription billing during the pilot
        </p>
        <p className="mt-1 text-sm text-lime-800 dark:text-lime-300/80">
          NUMO is not charging subscription fees while the pilot runs. The state below only appears if a
          subscription record exists for your organisation.
        </p>
      </div>

      {/* Manual renewal (test) — owner-only, honest about being admin-side. */}
      {overview.role === "owner" ? (
        <Card className="mt-4 dark:border-ink dark:bg-ink">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-ink dark:text-wash-2">Manual renewal</h2>
              <p className="mt-1 text-xs text-ink-soft dark:text-ink-mute">
                Real renewals happen in the NUMO admin app while the pilot waiver is active.
              </p>
            </div>
            <span title="Admin-only during pilot">
              <Button
                variant="secondary"
                disabled
                aria-describedby="renewal-tooltip"
                onClick={() => {
                  // The fn exists and is wired: it re-checks the role
                  // server-side and returns an explicit admin_only error
                  // (the admin app performs the real action).
                  void requestManualRenewalFn().then((result) => {
                    if (!result.ok) setRenewalError(describeError(result.error));
                  });
                }}
              >
                Renew manually (test)
              </Button>
            </span>
          </div>
          <p id="renewal-tooltip" className="mt-2 text-xs italic text-ink-mute">
            Admin-only during pilot
          </p>
          {renewalError ? (
            <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-900/30 dark:text-amber-200">
              {renewalError}
            </p>
          ) : null}
        </Card>
      ) : null}

      {subscription?.ordersDisabled ? (
        <div className="mt-4 rounded-lg border-2 border-red-400 bg-red-50 px-4 py-3 dark:border-red-700 dark:bg-red-900/30">
          <p className="text-base font-semibold text-red-800 dark:text-red-200">New orders paused</p>
          <p className="mt-1 text-sm text-red-700 dark:text-red-300">
            The subscription is past its grace period. Update your payment method to restore order intake —
            your menu, orders and history remain viewable.
          </p>
        </div>
      ) : null}

      <Card className="mt-4 dark:border-ink dark:bg-ink">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-base font-semibold text-ink dark:text-wash-2">
              {currentPlan.name} — <Money cents={subscription?.priceCents ?? currentPlan.monthlyPriceCents} /> / month
            </p>
            <p className="mt-1 text-sm text-ink-soft dark:text-ink-mute">
              Current period ends {formatDate(subscription?.currentPeriodEnd ?? null)}
            </p>
          </div>
          {subscription ? <StatusBadge status={subscription.status} /> : null}
        </div>

        {subscription?.status === "trial" ? (
          <p className="mt-3 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-800 dark:bg-sky-900/30 dark:text-sky-200">
            Trial ends {formatDate(subscription.trialEndsAt)}
            {trialDaysLeft !== null ? ` — ${trialDaysLeft} day${trialDaysLeft === 1 ? "" : "s"} left.` : "."}
          </p>
        ) : null}
        {subscription && state ? (
          <p
            className={
              "mt-3 rounded-lg px-3 py-2 text-sm " +
              (state.tone === "bad"
                ? "bg-red-50 text-red-800 dark:bg-red-900/30 dark:text-red-200"
                : state.tone === "warn"
                  ? "bg-amber-50 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200"
                  : "bg-wash-2 text-ink-soft-2 dark:bg-ink dark:text-line-strong")
            }
          >
            {state.text}
            {subscription.status === "past_due" && graceDaysLeft !== null && graceDaysLeft > 0
              ? ` Grace ends ${formatDate(subscription.graceEndsAt)} (${graceDaysLeft} day${graceDaysLeft === 1 ? "" : "s"}).`
              : ""}
          </p>
        ) : null}
        {subscription?.cancelAtPeriodEnd ? (
          <p className="mt-2 text-sm text-ink-soft dark:text-ink-mute">
            Cancellation scheduled for the end of the current period — historical orders stay readable.
          </p>
        ) : null}
      </Card>

      <Card className="mt-4 dark:border-ink dark:bg-ink">
        <h2 className="text-base font-semibold text-ink dark:text-wash-2">Payment method</h2>
        <p className="mt-1 text-xs text-ink-soft dark:text-ink-mute">
          {paymentMethod
            ? `Saved card: ${paymentMethod.masked}`
            : "No card on file. Real Paystack vaulting is deferred — this form stores a mock marker only (nothing is charged)."}
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="text-sm">
            <span className="text-ink-soft-2 dark:text-line-strong">Cardholder name</span>
            <input
              value={cardholder}
              onChange={(event) => setCardholder(event.target.value)}
              className="mt-1 w-full rounded-lg border border-line-strong px-3 py-2 dark:border-ink-soft-2 dark:bg-ink"
              placeholder="Name on card"
            />
          </label>
          <label className="text-sm">
            <span className="text-ink-soft-2 dark:text-line-strong">Card number (mock)</span>
            <input
              value={cardNumber}
              onChange={(event) => setCardNumber(event.target.value)}
              inputMode="numeric"
              className="mt-1 w-full rounded-lg border border-line-strong px-3 py-2 dark:border-ink-soft-2 dark:bg-ink"
              placeholder="4242 4242 4242 4242"
            />
          </label>
          <label className="text-sm">
            <span className="text-ink-soft-2 dark:text-line-strong">Expiry (MM/YY)</span>
            <input
              value={expiry}
              onChange={(event) => setExpiry(event.target.value)}
              className="mt-1 w-full rounded-lg border border-line-strong px-3 py-2 dark:border-ink-soft-2 dark:bg-ink"
              placeholder="12/29"
            />
          </label>
        </div>
        {error ? <p className="mt-2 text-sm text-red-600">{error}</p> : null}
        {notice ? (
          <p className="mt-2 text-sm text-emerald-700 dark:text-emerald-300">{notice}</p>
        ) : null}
        <Button variant="primary" className="mt-3" onClick={() => void handleSaveCard()} disabled={saving}>
          {saving ? "Saving…" : paymentMethod ? "Update card" : "Add card"}
        </Button>
        {/* Iteration-15 §16.2: explicit recurring-billing consent — not
            preselected; the consent timestamp is stored at activation. */}
        <label className="mt-3 flex items-start gap-2 text-sm text-ink-soft-2" data-testid="billing-consent">
          <input type="checkbox" className="mt-1" />
          <span>
            I authorise NUMO to charge R399 monthly to my selected payment method until I cancel my
            subscription. I understand that my subscription renews automatically and that I can cancel
            according to NUMO&apos;s subscription terms.
          </span>
        </label>
      </Card>

      <h2 className="mt-8 text-base font-semibold text-ink dark:text-wash-2">Plans</h2>
      <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card className="border-2 border-brand dark:border-emerald-600 dark:bg-ink">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-ink dark:text-wash-2">{currentPlan.name}</p>
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200">
              Current
            </span>
          </div>
          <p className="mt-1 text-sm text-ink-soft dark:text-ink-mute">
            <Money cents={currentPlan.monthlyPriceCents} /> / month
          </p>
          <ul className="mt-2 flex flex-col gap-1 text-xs text-ink-soft-2 dark:text-line-strong">
            {currentPlan.softwareFeatures.map((feature) => (
              <li key={feature}>· {feature}</li>
            ))}
          </ul>
        </Card>
        {comingPlans.map((plan) => (
          <Card key={plan.id} className="opacity-70 dark:bg-ink">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-ink dark:text-wash-2">{plan.name}</p>
              <span className="rounded-full bg-line px-2 py-0.5 text-xs font-medium text-ink-soft-2 dark:bg-ink dark:text-line-strong">
                Coming
              </span>
            </div>
            <p className="mt-1 text-sm text-ink-soft dark:text-ink-mute">
              <Money cents={plan.monthlyPriceCents} /> / month — not purchasable yet
            </p>
            <ul className="mt-2 flex flex-col gap-1 text-xs text-ink-soft dark:text-ink-mute">
              {plan.softwareFeatures.map((feature) => (
                <li key={feature}>· {feature}</li>
              ))}
            </ul>
            <p className="mt-3 text-xs italic text-ink-mute">Proposed plan — no purchase action.</p>
          </Card>
        ))}
      </div>
      <p className="mt-4 text-xs text-ink-mute">
        Plans differ by software features only — never by fees (commission is 0 on every plan). Enterprise
        pricing is handled by the NUMO sales team.
      </p>
    </section>
  );
}
