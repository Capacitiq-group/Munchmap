/**
 * Pricing page: locked plan comparison + FAQ + CTA to /for-restaurants.
 */
import { Link } from "@tanstack/react-router";
import { PlanCard } from "./for-restaurants";
import { LOCKED_PLAN_ASSURANCES, PLANS } from "../lib/plans";

const FAQ = [
  {
    q: "Can I cancel?",
    a: "Yes — cancel any time from the portal. Your plan runs to the end of the paid month; after a 7-day grace period order intake pauses, and your menu, order history and reviews stay available read-only.",
  },
  {
    q: "Is there a trial?",
    a: "Every new restaurant gets a 14-day trial on Starter before the first monthly charge. No setup fee, no lock-in.",
  },
  {
    q: "What is the 7-day grace period?",
    a: "If a payment fails we don't cut you off instantly: you get 7 days of grace to update your card. During grace orders keep coming; after it, orders pause until the subscription is active again.",
  },
  {
    q: "Who pays the Paystack fees?",
    a: "Card processing fees are split all-proportional at charge time — the restaurant pays its share (the food subtotal) and NUMO pays its share (platform fees and delivery pass-through). We never take our share out of your food revenue.",
  },
  {
    q: "What is Busy Mode?",
    a: "A one-tap switch in the portal for when the kitchen is slammed: listed ETAs extend honestly so customers know what they're waiting for instead of finding out at the door.",
  },
  {
    q: "What does 'coming soon' mean for Growth and Business?",
    a: "Exactly that: the plans are announced and priced, but not switched on yet. Starter is live today — you can start on Starter and move up when the higher tiers launch.",
  },
  {
    q: "Do you take commission on food?",
    a: "Never. 0% food commission on every plan, no individual service fee, no setup fee. NUMO earns one monthly subscription.",
  },
];

export function PricingPage() {
  return (
    <main>
      <section className="bg-cream py-14">
        <div className="mx-auto max-w-4xl px-4 text-center">
          <p className="text-sm font-semibold uppercase tracking-widest text-[#FF4000]">Pricing</p>
          <h1 className="mt-3 font-display text-4xl font-bold text-[#FF4000] sm:text-5xl">
            One subscription. Zero commission.
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-lg text-stone-600">
            Plans differ by software features only. Every plan keeps food commission at 0% and
            leaves the customer's in-store prices untouched.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            {LOCKED_PLAN_ASSURANCES.map((a) => (
              <span key={a} className="rounded-full bg-brand-soft px-4 py-1.5 text-xs font-medium text-[#FF4000]">
                {a}
              </span>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-14">
        <div className="grid gap-4 lg:grid-cols-3">
          {PLANS.map((p) => (
            <PlanCard key={p.id} plan={p} />
          ))}
        </div>
        <p className="mt-4 text-xs text-stone-500">
          All prices exclude VAT · monthly in advance · 14-day trial · 7-day grace · cancel any time.
        </p>
      </section>

      <section className="bg-white py-14">
        <div className="mx-auto max-w-3xl px-4">
          <h2 className="font-display text-3xl font-bold text-[#FF4000]">Frequently asked</h2>
          <div className="mt-6 space-y-4">
            {FAQ.map((item) => (
              <details key={item.q} className="rounded-xl border border-stone-200 p-5">
                <summary className="cursor-pointer font-semibold text-stone-800">{item.q}</summary>
                <p className="mt-2 text-sm text-stone-600">{item.a}</p>
              </details>
            ))}
          </div>
          <div className="mt-10 rounded-xl bg-brand p-8 text-center">
            <h3 className="font-display text-2xl font-bold text-white">Ready to list your kitchen?</h3>
            <Link
              to="/for-restaurants"
              className="mt-4 inline-block rounded-lg bg-lime px-6 py-3 text-sm font-semibold text-[#FF4000] hover:brightness-105"
            >
              Apply now — Starter is available
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
