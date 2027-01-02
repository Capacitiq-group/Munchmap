/** Shared empty state for screens that arrive in the next build. */

import { Card } from "@numo/ui";

export function PlaceholderScreen({ title, description }: { title: string; description?: string }) {
  return (
    <section>
      <h1 className="text-xl font-semibold text-ink dark:text-wash-2">{title}</h1>
      {description ? <p className="mt-1 text-sm text-ink-soft dark:text-ink-mute">{description}</p> : null}
      <Card className="mt-6 dark:border-ink dark:bg-ink">
        <div className="flex flex-col items-center gap-3 py-10 text-center">
          <div aria-hidden className="h-12 w-12 rounded-full border-2 border-dashed border-line-strong dark:border-ink-soft-2" />
          <p className="text-sm font-medium text-ink-deep dark:text-line">Coming in the next build</p>
          <p className="max-w-sm text-sm text-ink-soft dark:text-ink-mute">
            This part of the portal is scaffolded and wired for navigation; the feature lands in an
            upcoming build.
          </p>
        </div>
      </Card>
    </section>
  );
}
