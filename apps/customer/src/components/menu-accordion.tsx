/**
 * Collapsible menu categories (iteration-12 §3.4). Each category is an
 * accordion header (name left, item count + chevron right) that expands and
 * collapses with a smooth height fade. Defaults: all collapsed on mobile,
 * the first category expanded on desktop; the state persists for the
 * browser session (sessionStorage, per restaurant).
 */
import { useEffect, useState } from "react";
import type { MenuCategoryGroup } from "./presets";

function useDefaultCollapsed(): boolean {
  const [collapsed, setCollapsed] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    setCollapsed(!mq.matches);
    const onChange = (e: MediaQueryListEvent) => setCollapsed(!e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return collapsed;
}

export function MenuAccordion({
  restaurantId,
  groups,
  renderItem,
  closed,
}: {
  restaurantId: string;
  groups: MenuCategoryGroup[];
  renderItem: (item: MenuCategoryGroup["items"][number]) => React.ReactNode;
  closed: boolean;
}) {
  const defaultCollapsed = useDefaultCollapsed();
  const storageKey = `numo-menu-accordion:${restaurantId}`;
  const [open, setOpen] = useState<Set<string>>(() => {
    // Initial state is deferred so the desktop default can be applied after
    // mount without SSR mismatch (see effect below).
    return new Set();
  });
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(storageKey);
      if (raw) {
        setOpen(new Set(JSON.parse(raw) as string[]));
      } else if (!defaultCollapsed && groups.length > 0) {
        setOpen(new Set([groups[0]!.id]));
      }
    } catch {
      if (!defaultCollapsed && groups.length > 0) setOpen(new Set([groups[0]!.id]));
    }
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurantId]);

  function toggle(id: string) {
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        window.sessionStorage.setItem(storageKey, JSON.stringify([...next]));
      } catch {
        /* private mode — state lives for this render only */
      }
      return next;
    });
  }

  return (
    <div data-testid="menu-accordion">
      {groups.map((group) => {
        const isOpen = open.has(group.id);
        const panelId = `menu-panel-${group.id}`;
        return (
          <div key={group.id} className="border-b border-line">
            <button
              type="button"
              onClick={() => toggle(group.id)}
              aria-expanded={isOpen}
              aria-controls={panelId}
              data-testid={`menu-category-${group.id}`}
              className="flex w-full items-center justify-between gap-3 py-3 text-left"
            >
              <span className="font-display text-xl text-ink">{group.name}</span>
              <span className="flex items-center gap-2">
                <span className="rounded-full bg-wash-2 px-2 py-0.5 text-xs font-semibold text-ink-soft tabular">
                  {group.items.length} {group.items.length === 1 ? "item" : "items"}
                </span>
                <svg
                  aria-hidden
                  viewBox="0 0 20 20"
                  className={`h-4 w-4 text-brand transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`}
                  fill="currentColor"
                >
                  <path d="M5.5 7.5L10 12l4.5-4.5" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" />
                </svg>
              </span>
            </button>
            <div
              id={panelId}
              className={`grid transition-all duration-300 ease-in-out ${isOpen || !ready ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}
            >
              <div className="overflow-hidden">
                <div className="flex flex-col gap-3 pb-4">{group.items.map(renderItem)}</div>
              </div>
            </div>
          </div>
        );
      })}
      {closed ? (
        <p className="mt-3 rounded-lg bg-wash px-3 py-2 text-xs text-ink-soft">
          The kitchen is closed right now — you can still browse the menu and add items; checkout unlocks during trading hours.
        </p>
      ) : null}
    </div>
  );
}
