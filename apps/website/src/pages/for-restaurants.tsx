/**
 * For-restaurants page: pitch + feature list + the three locked pricing
 * cards (Starter available now; Growth/Business coming soon) + the
 * restaurant application form (website_leads type restaurant_application).
 */
import { LeadForm } from "../components/lead-form";
import { LOCKED_PLAN_ASSURANCES, PLANS } from "../lib/plans";

const FEATURES = [
  { title: "Menu management", body: "Categories, items, prices, availability and photos — updated live." },
  { title: "Live order queue", body: "Accept, prepare and hand off marketplace orders in real time." },
  { title: "Kitchen display (KDS)", body: "A clean screen per ticket so the pass never falls behind." },
  { title: "QR table & dine-in", body: "Guests scan, order and pay at their table — coming with Growth." },
  { title: "Counter orders", body: "Walk-up orders taken on the same system — one menu, every channel." },
  { title: "Group orders", body: "Everyone orders from one link for the office or the braai — coming with Growth." },
  { title: "Mini-website (4 templates)", body: "A free site for your kitchen with menu, hours and story." },
  { title: "Busy Mode", body: "Flip it when you're slammed — ETAs extend honestly, orders keep flowing." },
  { title: "Reviews", body: "Real reviews from real orders, answered from your portal." },
  { title: "Analytics", body: "Order and revenue reporting — coming later this year." },
];

export function PlanCard({ plan, compact = false }: { plan: (typeof PLANS)[number]; compact?: boolean }) {
  const available = plan.availability === "available";
  return (
    <div
      data-plan={plan.id}
      className={`flex flex-col rounded-xl border bg-white p-6 ${
        available ? "border-brand shadow-md" : "border-line"
      }`}
    >
      <div className="flex items-center justify-between">
        <h3 className="font-display text-2xl font-bold text-brand">{plan.name}</h3>
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
            available ? "bg-lime/30 text-brand" : "bg-wash-2 text-ink-soft"
          }`}
        >
          {available ? "Available now" : "Coming soon"}
        </span>
      </div>
      <p className="mt-3 text-3xl font-bold text-ink tabular">
        R{plan.randsPerMonth.toLocaleString("en-ZA")}
        <span className="text-sm font-medium text-ink-soft">/mo</span>
      </p>
      <p className="mt-2 text-sm text-ink-soft-2">{plan.blurb}</p>
      <ul className={`mt-4 space-y-1.5 text-sm text-ink-soft-2 ${compact ? "" : "flex-1"}`}>
        {plan.features.map((f) => (
          <li key={f} className="flex gap-2">
            <span aria-hidden className="text-brand">✓</span>
            {f}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ForRestaurantsPage() {
  return (
    <main>
      <section className="bg-cream py-14">
        <div className="mx-auto max-w-4xl px-4 text-center">
          <p className="text-sm font-semibold uppercase tracking-widest text-brand">For restaurants</p>
          <h1 className="mt-3 font-display text-4xl font-bold text-brand sm:text-5xl">
            Your kitchen, every channel — one subscription, 0% commission.
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-lg text-ink-soft-2">
            NUMO puts your menu on the marketplace, the counter, the table and the web — and lets
            you keep every rand of food revenue. Plans differ by software features, never by fees.
          </p>
        </div>
      </section>

      {/* ------------------------------------------------------ features */}
      <section className="mx-auto max-w-6xl px-4 py-14">
        <h2 className="font-display text-3xl font-bold text-brand">Everything in the box</h2>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title} className="rounded-xl border border-line bg-white p-5">
              <h3 className="font-semibold text-brand">{f.title}</h3>
              <p className="mt-2 text-sm text-ink-soft-2">{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* --------------------------------------------- Founding 30 (iteration-14 §3) */}
      <section className="mx-auto max-w-6xl px-4 py-14">
        <h2 className="font-display text-3xl font-bold text-brand">Founding 30</h2>
        <p className="mt-2 max-w-3xl text-sm text-ink-soft-2">
          Every new restaurant already gets a full 30-day Starter trial. Founding 30 participants
          get <strong>full Starter access for those 30 days, plus</strong>: personalised onboarding,
          the Canva marketing toolkit, social media spotlight, launch campaign inclusion, early
          access to new features, direct founder communication, a 12-month price lock, and the
          Founding badge on their storefront.
        </p>
        <ul className="mt-4 grid gap-2 text-sm text-ink-soft-2 sm:grid-cols-2">
          <li>Personalised onboarding with the NUMO team</li>
          <li>Canva marketing toolkit</li>
          <li>Social media spotlight</li>
          <li>Launch campaign inclusion</li>
          <li>Early access to features</li>
          <li>Direct founder communication</li>
          <li>12-month price lock</li>
          <li>Founding badge on your storefront</li>
        </ul>
        <p className="mt-3 text-xs text-ink-mute">
          Founding participation is invitation-based and limited to 30 restaurants.
        </p>
      </section>

      {/* ------------------------------------------------- pricing cards */}
      <section className="bg-white py-14">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="font-display text-3xl font-bold text-brand">Simple monthly plans</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {LOCKED_PLAN_ASSURANCES.map((a) => (
              <p key={a} className="rounded-lg bg-brand-soft px-4 py-3 text-sm font-medium text-brand">
                {a}
              </p>
            ))}
          </div>
          <div className="mt-6 grid gap-4 lg:grid-cols-3">
            {PLANS.map((p) => (
              <PlanCard key={p.id} plan={p} />
            ))}
          </div>
          <p className="mt-4 text-xs text-ink-soft">
            All prices exclude VAT. 30-day trial, then monthly in advance. Cancel any time — after
            a 7-day grace period orders pause; your history stays available read-only.
          </p>
        </div>
      </section>

      {/* --------------------------------------------- application form */}
      <section className="mx-auto max-w-2xl px-4 py-14" id="apply">
        <h2 className="font-display text-3xl font-bold text-brand">List your restaurant</h2>
        <p className="mt-2 text-sm text-ink-soft-2">
          Tell us about your kitchen — we review applications within two working days.
        </p>
        <div className="mt-6">
          <LeadForm
            form="for-restaurants"
            fields={["restaurant_name", "name", "email", "phone", "area"]}
            showCuisines
            source="for-restaurants-page"
            submitLabel="Apply to list"
            consentLabel="I agree that NUMO may store these details and contact me about my application."
          />
        </div>
      </section>
    </main>
  );
}
