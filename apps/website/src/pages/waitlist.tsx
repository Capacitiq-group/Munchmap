/**
 * Customer early-access waitlist (website_leads type customer_waitlist).
 */
import { LeadForm } from "../components/lead-form";

export function WaitlistPage() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-14">
      <h1 className="font-display text-4xl font-bold text-[#FF4000]">Join the waitlist</h1>
      <p className="mt-2 text-sm text-stone-600">
        NUMO is opening city by city. Leave your details and we'll invite you the moment your area
        goes live — founding members get welcome credits.
      </p>
      <div className="mt-8">
        <LeadForm
          form="waitlist"
          fields={["name", "email", "area"]}
          source="waitlist-page"
          submitLabel="Join the waitlist"
          consentLabel="I agree that NUMO may store these details and email me when NUMO launches in my area."
        />
      </div>
    </main>
  );
}
