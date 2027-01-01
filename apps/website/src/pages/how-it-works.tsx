/**
 * How-it-works page: customer + restaurant journeys, the collection
 * lifecycle, Busy Mode, Meet to Connect and group orders.
 */
import { Link } from "@tanstack/react-router";

const CUSTOMER_JOURNEY = [
  "Browse kitchens by cuisine, area or curated collection.",
  "Open a restaurant — prices are the in-store menu, not a marked-up copy.",
  "Order for collection, delivery or as part of a group order.",
  "Pay with card (Paystack) and Numo Credits if you have them.",
  "Track the order live; collect with your code or meet the courier.",
];

const RESTAURANT_JOURNEY = [
  "Apply on this site — approved kitchens get a 14-day Starter trial.",
  "Build the menu, hours and collection areas in the portal.",
  "Orders land on the live queue and the kitchen display at once.",
  "Counter and QR table orders use the same menu and the same system.",
  "Fees split at charge time; the food subtotal is always yours.",
];

const COLLECTION_LIFECYCLE = [
  ["Placed", "The order is confirmed and sent to the kitchen instantly."],
  ["Accepted", "The restaurant accepts within 5 minutes or it auto-cancels with a full refund."],
  ["Preparing", "The kitchen display counts down the prep time (honestly extended in Busy Mode)."],
  ["Ready", "You get a collection code and a nudge — 'I'm heading to collect' is advisory."],
  ["Collected", "Either you or the restaurant confirms handover; a short dispute window opens."],
];

export function HowItWorksPage() {
  return (
    <main>
      <section className="bg-cream py-14">
        <div className="mx-auto max-w-4xl px-4 text-center">
          <p className="text-sm font-semibold uppercase tracking-widest text-[#FF4000]">How it works</p>
          <h1 className="mt-3 font-display text-4xl font-bold text-[#FF4000] sm:text-5xl">
            From order to handover, honestly.
          </h1>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-14">
        <div className="grid gap-8 md:grid-cols-2">
          <div className="rounded-xl border border-stone-200 bg-white p-6">
            <h2 className="font-display text-2xl font-bold text-[#FF4000]">The customer journey</h2>
            <ol className="mt-4 space-y-3 text-sm text-stone-600">
              {CUSTOMER_JOURNEY.map((step, i) => (
                <li key={i} className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-bold text-[#FF4000] tabular">
                    {i + 1}
                  </span>
                  {step}
                </li>
              ))}
            </ol>
            <Link to="/waitlist" className="mt-4 inline-block text-sm font-medium text-[#FF4000] hover:underline">
              Join the early-access waitlist →
            </Link>
          </div>
          <div className="rounded-xl border border-stone-200 bg-white p-6">
            <h2 className="font-display text-2xl font-bold text-[#FF4000]">The restaurant journey</h2>
            <ol className="mt-4 space-y-3 text-sm text-stone-600">
              {RESTAURANT_JOURNEY.map((step, i) => (
                <li key={i} className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-bold text-[#FF4000] tabular">
                    {i + 1}
                  </span>
                  {step}
                </li>
              ))}
            </ol>
            <Link to="/for-restaurants" className="mt-4 inline-block text-sm font-medium text-[#FF4000] hover:underline">
              Apply to list →
            </Link>
          </div>
        </div>

        <h2 className="mt-14 font-display text-3xl font-bold text-[#FF4000]">The collection lifecycle</h2>
        <div className="mt-6 grid gap-4 md:grid-cols-5">
          {COLLECTION_LIFECYCLE.map(([title, body]) => (
            <div key={title} className="rounded-xl border border-stone-200 bg-white p-4">
              <p className="font-semibold text-[#FF4000]">{title}</p>
              <p className="mt-2 text-xs text-stone-600">{body}</p>
            </div>
          ))}
        </div>

        <div className="mt-14 grid gap-4 md:grid-cols-3">
          <div className="rounded-xl bg-brand p-6 text-white">
            <h3 className="font-display text-xl font-bold">Busy Mode</h3>
            <p className="mt-2 text-sm text-white/85">
              One tap when the kitchen is slammed: ETAs extend honestly and the app tells customers
              why. We'd rather warn you than lie to you.
            </p>
          </div>
          <div className="rounded-xl bg-brand p-6 text-white">
            <h3 className="font-display text-xl font-bold">Meet to Connect</h3>
            <p className="mt-2 text-sm text-white/85">
              For tricky-to-find addresses: the courier and customer agree on a nearby meeting point
              from templated messages — no driving in circles.
            </p>
          </div>
          <div className="rounded-xl bg-brand p-6 text-white">
            <h3 className="font-display text-xl font-bold">Group orders</h3>
            <p className="mt-2 text-sm text-white/85">
              One link, everyone adds their own items, the champion checks out once. A tiny
              per-person coordination fee (R3–R5) keeps it fair — restaurants still pay 0% commission.
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}
