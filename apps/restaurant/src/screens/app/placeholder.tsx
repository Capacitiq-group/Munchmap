/** Shared empty state for screens that arrive in the next build. */

import { Card } from "@munchmap/ui";

export function PlaceholderScreen({ title, description }: { title: string; description?: string }) {
  return (
    <section>
      <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">{title}</h1>
      {description ? <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">{description}</p> : null}
      <Card className="mt-6 dark:border-stone-800 dark:bg-stone-900">
        <div className="flex flex-col items-center gap-3 py-10 text-center">
          <div aria-hidden className="h-12 w-12 rounded-full border-2 border-dashed border-stone-300 dark:border-stone-600" />
          <p className="text-sm font-medium text-stone-700 dark:text-stone-200">Coming in the next build</p>
          <p className="max-w-sm text-sm text-stone-500 dark:text-stone-400">
            This part of the portal is scaffolded and wired for navigation; the feature lands in an
            upcoming build.
          </p>
        </div>
      </Card>
    </section>
  );
}
