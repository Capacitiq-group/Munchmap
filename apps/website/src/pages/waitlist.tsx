/**
 * Customer early-access waitlist (website_leads type customer_waitlist).
 */
import { LeadForm } from "../components/lead-form";

export function WaitlistPage() {
  return (
    <main className="page page-narrow">
      <h1 className="page-title text-ink">Join the waitlist</h1>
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
