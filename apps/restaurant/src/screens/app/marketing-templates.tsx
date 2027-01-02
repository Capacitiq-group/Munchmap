/** Library of free Canva templates, filtered by category. */
import { useEffect, useState } from "react";
import { TEMPLATE_CATEGORIES, type MarketingTemplate } from "@numo/types";
import { marketingTemplatesFn } from "../../server/marketing-templates.js";

export function MarketingTemplatesScreen() {
  const [category, setCategory] = useState<string>("All");
  const [templates, setTemplates] = useState<MarketingTemplate[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    marketingTemplatesFn()
      .then((res) => (res.ok ? setTemplates(res.data) : setFailed(true)))
      .catch(() => setFailed(true));
  }, []);

  const all = templates ?? [];
  const shown = all.filter((t) => category === "All" || t.category === category);
  const used = TEMPLATE_CATEGORIES.filter((c) => all.some((t) => t.category === c));

  return (
    <div>
      <h1 className="page-title text-stone-900 dark:text-stone-100">Marketing templates</h1>
      <p className="mt-3 max-w-xl text-stone-500 dark:text-stone-400">
        Free Canva designs for your restaurant. Open one, add your details and download it from Canva.
      </p>

      {used.length > 0 ? (
        <div className="mt-8 flex gap-2 overflow-x-auto pb-2" role="group" aria-label="Filter by category">
          {(["All", ...used] as const).map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={category === c}
              onClick={() => setCategory(c)}
              className={`shrink-0 rounded-full border px-5 text-sm font-medium ${
                category === c ? "border-ink bg-ink text-ink-contrast" : "border-stone-300 text-ink dark:border-stone-700"
              }`}
            >
              {c}
            </button>
          ))}
        </div>
      ) : null}

      {shown.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-dashed border-stone-300 p-10 text-center text-stone-500 dark:border-stone-700">
          {failed ? "Templates could not be loaded. Refresh to try again." : templates === null ? "Loading templates…" : "Templates are on the way. Check back soon."}
        </p>
      ) : (
        <ul className="mt-6 grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((t) => (
            <li key={t.id} className="flex flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900">
              <img src={t.thumbnailUrl} alt={`${t.title} preview`} loading="lazy" className="aspect-[4/5] w-full bg-stone-100 object-contain dark:bg-stone-800" />
              <div className="flex flex-1 flex-col gap-2 p-5">
                <p className="text-sm text-stone-500 dark:text-stone-400">{t.category}</p>
                <h2 className="panel-title text-stone-900 dark:text-stone-100">{t.title}</h2>
                <p className="flex-1 text-sm leading-relaxed text-stone-500 dark:text-stone-400">{t.description}</p>
                <a
                  href={t.canvaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 flex min-h-12 items-center justify-center rounded-xl bg-ink px-5 text-sm font-semibold text-ink-contrast hover:opacity-90"
                >
                  Use in Canva
                </a>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
