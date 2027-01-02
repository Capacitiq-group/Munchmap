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
      <h1 className="font-display text-4xl font-bold text-brand">{doc.title}</h1>

      <div
        data-draft-banner="true"
        className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800"
      >
        {doc.draftBanner} {doc.lastUpdated ? `· Last updated ${doc.lastUpdated}` : ""}
      </div>

      <p className="mt-3 text-sm text-ink-soft-2">
        Legal contact:{" "}
        <a href={`mailto:${privacyEmail()}`} className="font-medium text-brand hover:underline">
          {privacyEmail()}
        </a>
      </p>

      {/* Markdown rendered by the dependency-free local renderer from the
          trusted docs/ source (all HTML escaped before formatting). */}
      <div className="legal-doc mt-8 space-y-4 text-sm leading-relaxed text-ink-deep [&_blockquote]:border-l-4 [&_blockquote]:border-amber-300 [&_blockquote]:pl-4 [&_code]:rounded [&_code]:bg-wash-2 [&_code]:px-1 [&_h1]:font-display [&_h1]:text-2xl [&_h1]:font-bold [&_h1]:text-brand [&_h2]:font-display [&_h2]:text-2xl [&_h2]:font-bold [&_h2]:text-brand [&_h3]:text-lg [&_h3]:font-semibold [&_h3]:text-ink [&_h4]:font-semibold [&_h4]:text-ink [&_li]:ml-5 [&_ol_li]:list-decimal [&_strong]:text-ink [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-line-strong [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-line-strong [&_th]:bg-wash [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_ul_li]:list-disc">
        {doc.found ? (
          <div dangerouslySetInnerHTML={{ __html: doc.html }} />
        ) : (
          <p className="rounded-xl border border-line bg-white px-4 py-3">
            This policy document is not available right now — please contact us and we will send
            you a copy.
          </p>
        )}
      </div>
    </main>
  );
}
