/**
 * Contact page: general contact form (website_leads type contact) + the
 * support and privacy aliases.
 */
import { LeadForm } from "../components/lead-form";
import { privacyEmail, supportEmail } from "../lib/site";

export function ContactPage() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-14">
      <h1 className="font-display text-4xl font-bold text-[#FF4000]">Contact NUMO</h1>
      <p className="mt-2 text-sm text-stone-600">
        Questions about orders, listings or this policy? Send us a message.
      </p>

      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        <a
          href={`mailto:${supportEmail()}`}
          className="rounded-xl border border-stone-200 bg-white p-4 text-sm hover:shadow-sm"
        >
          <span className="block font-semibold text-[#FF4000]">Customer support</span>
          <span className="mt-1 block text-stone-600">{supportEmail()}</span>
        </a>
        <a
          href={`mailto:${privacyEmail()}`}
          className="rounded-xl border border-stone-200 bg-white p-4 text-sm hover:shadow-sm"
        >
          <span className="block font-semibold text-[#FF4000]">Privacy &amp; data requests</span>
          <span className="mt-1 block text-stone-600">{privacyEmail()}</span>
        </a>
      </div>

      <div className="mt-8">
        <LeadForm
          form="contact"
          fields={["name", "email", "subject", "message"]}
          showRoleSelect
          source="contact-page"
          submitLabel="Send message"
          consentLabel="I agree that NUMO may store these details and reply to my message."
        />
      </div>
    </main>
  );
}
