/**
 * Legal document page renderer: DRAFT banner + last-updated date + the
 * markdown body rendered by the tiny local renderer. Contact alias comes
 * from PUBLIC_PRIVACY_EMAIL (default privacy@numo.co.za).
 */
import { privacyEmail } from "../lib/site";
import type { LegalDoc } from "../lib/legal-docs";

export function LegalPage({ doc }: { doc: LegalDoc }) {
  return (
    <main className="mx-auto max-w-3xl px-4 py-14">
      <h1 className="font-display text-4xl font-bold text-[#FF4000]">{doc.title}</h1>

      <div
        data-draft-banner="true"
        className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800"
      >
        {doc.draftBanner} {doc.lastUpdated ? `· Last updated ${doc.lastUpdated}` : ""}
      </div>

      <p className="mt-3 text-sm text-stone-600">
        Legal contact:{" "}
        <a href={`mailto:${privacyEmail()}`} className="font-medium text-[#FF4000] hover:underline">
          {privacyEmail()}
        </a>
      </p>

      {/* Markdown rendered by the dependency-free local renderer from the
          trusted docs/ source (all HTML escaped before formatting). */}
      <div className="legal-doc mt-8 space-y-4 text-sm leading-relaxed text-stone-700 [&_blockquote]:border-l-4 [&_blockquote]:border-amber-300 [&_blockquote]:pl-4 [&_code]:rounded [&_code]:bg-stone-100 [&_code]:px-1 [&_h1]:font-display [&_h1]:text-2xl [&_h1]:font-bold [&_h1]:text-[#FF4000] [&_h2]:font-display [&_h2]:text-2xl [&_h2]:font-bold [&_h2]:text-[#FF4000] [&_h3]:text-lg [&_h3]:font-semibold [&_h3]:text-stone-800 [&_h4]:font-semibold [&_h4]:text-stone-800 [&_li]:ml-5 [&_ol_li]:list-decimal [&_strong]:text-stone-900 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-stone-300 [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-stone-300 [&_th]:bg-stone-50 [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_ul_li]:list-disc">
        {doc.found ? (
          <div dangerouslySetInnerHTML={{ __html: doc.html }} />
        ) : (
          <p className="rounded-xl border border-stone-200 bg-white px-4 py-3">
            This policy document is not available right now — please contact us and we will send
            you a copy.
          </p>
        )}
      </div>
    </main>
  );
}
