/**
 * Multi-restaurant cart drawer (iteration-12 §4). One section per
 * restaurant group; only ONE restaurant can be checked out at a time — the
 * drawer routes to that restaurant's checkout and leaves every other
 * group untouched ("Saved for later — checkout separately").
 */
import { useEffect, useState } from "react";
import { getPb } from "../lib/pocketbase";
import {
  cartItemCount,
  clearAllCarts,
  foodSubtotalCents,
  loadAllCarts,
  removeLine,
  saveCart,
  setLineQuantity,
  type CartLine,
} from "../lib/cart";

export interface CartDrawerProps {
  open: boolean;
  onClose: () => void;
  /** Notifies the host that cart contents changed (badge refresh). */
  onChange: () => void;
  /** Navigates to the restaurant page with checkout opened. */
  onCheckout: (restaurantId: string) => void;
  /** Restaurant open/closed verdicts by id (from any loaded page data). */
  closedIds?: ReadonlySet<string>;
}

interface GroupView {
  restaurantId: string;
  name: string;
  logoUrl: string | null;
  lines: CartLine[];
}

export function CartDrawer({ open, onClose, onChange, onCheckout, closedIds }: CartDrawerProps) {
  const [groups, setGroups] = useState<GroupView[]>([]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    async function load() {
      const storage = window.localStorage;
      const carts = loadAllCarts(storage);
      const pb = getPb();
      const views: GroupView[] = [];
      for (const [restaurantId, lines] of Object.entries(carts)) {
        const rec = await pb
          .collection("restaurants")
          .getOne(restaurantId, { fields: "name,logo", requestKey: null })
          .catch(() => null);
        views.push({
          restaurantId,
          name: rec?.name ? String(rec.name) : "Restaurant",
          logoUrl: rec?.logo ? pb.files.getURL(rec, String(rec.logo)) : null,
          lines,
        });
      }
      if (!cancelled) setGroups(views);
    }
    void load();
    // Same-tab cart writes (restaurant pages, steppers) bypass the storage
    // event — refresh while open so the drawer never shows a stale cart.
    const t = setInterval(load, 1000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [open]);

  function update(restaurantId: string, lines: CartLine[]) {
    saveCart(window.localStorage, restaurantId, lines);
    setGroups((current) => {
      const next = current
        .map((g) => (g.restaurantId === restaurantId ? { ...g, lines } : g))
        .filter((g) => g.lines.length > 0);
      return next;
    });
    onChange();
  }

  return (
    <div className={`fixed inset-0 z-[70] ${open ? "" : "pointer-events-none"}`} aria-hidden={!open}>
      {/* Penn Blue translucent overlay */}
      <div
        className={`absolute inset-0 bg-brand-dark/60 transition-opacity duration-200 ${open ? "opacity-100" : "opacity-0"}`}
        onClick={onClose}
      />
      <aside
        role="dialog"
        aria-label="Your cart"
        data-testid="cart-drawer"
        className={`absolute right-0 top-0 flex h-full w-full max-w-md flex-col bg-canvas shadow-2xl transition-transform duration-250 md:bottom-sheet ${open ? "translate-x-0" : "translate-x-full"}`}
      >
        <header className="flex items-center justify-between bg-brand-dark px-4 py-3 text-white">
          <h2 className="font-display text-xl">Your cart</h2>
          <button type="button" onClick={onClose} aria-label="Close cart" className="rounded-lg px-2 py-1 text-white/80 hover:bg-white/10">
            ✕
          </button>
        </header>

        {groups.length > 1 ? (
          <p className="bg-wash px-4 py-2 text-xs font-medium text-ink-soft" data-testid="multi-restaurant-notice">
            You have items from {groups.length} restaurants — check out one at a time. The others stay saved.
          </p>
        ) : null}

        <div className="flex-1 overflow-y-auto px-4 py-3">
          {groups.length === 0 ? (
            <div className="mt-10 text-center">
              <p className="text-lg font-semibold text-ink">Your cart is empty</p>
              <p className="mt-1 text-sm text-ink-soft">Browse restaurants and add something tasty.</p>
              <button
                type="button"
                onClick={onClose}
                className="mt-4 rounded-full bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark"
              >
                Browse restaurants
              </button>
            </div>
          ) : (
            groups.map((group) => {
              const closed = closedIds?.has(group.restaurantId) ?? false;
              return (
                <section key={group.restaurantId} className="mb-5 rounded-2xl border border-line bg-white p-3" data-testid={`cart-group-${group.restaurantId}`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {group.logoUrl ? (
                        <span className="inline-flex h-9 w-9 items-center justify-center overflow-hidden rounded-lg bg-brand-dark">
                          <img src={group.logoUrl} alt="" className="h-9 w-9 object-contain" />
                        </span>
                      ) : (
                        <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-brand-dark font-display text-xs text-white">
                          {group.name.slice(0, 8)}
                        </span>
                      )}
                      <span className="font-semibold text-ink">{group.name}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        saveCart(window.localStorage, group.restaurantId, []);
                        setGroups((cur) => cur.filter((g) => g.restaurantId !== group.restaurantId));
                        onChange();
                      }}
                      className="text-xs font-semibold text-brand hover:underline"
                    >
                      Clear
                    </button>
                  </div>

                  <ul className="mt-2 flex flex-col divide-y divide-wash-2">
                    {group.lines.map((line) => (
                      <li key={line.menuItemId} className="flex items-center justify-between gap-2 py-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-ink">{line.name}</p>
                          <p className="text-xs text-ink-soft tabular">R{(line.priceCents / 100).toFixed(2)}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="inline-flex h-7 items-center gap-1 rounded-full bg-brand px-1 text-white">
                            <button
                              type="button"
                              aria-label={`Remove one ${line.name}`}
                              onClick={() => update(group.restaurantId, setLineQuantity(group.lines, line.menuItemId, line.quantity - 1))}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-full font-bold hover:bg-brand-dark"
                            >
                              −
                            </button>
                            <span className="min-w-4 text-center text-sm font-bold tabular">{line.quantity}</span>
                            <button
                              type="button"
                              aria-label={`Add one ${line.name}`}
                              onClick={() => update(group.restaurantId, setLineQuantity(group.lines, line.menuItemId, line.quantity + 1))}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-full font-bold hover:bg-brand-dark"
                            >
                              +
                            </button>
                          </span>
                          <button
                            type="button"
                            aria-label={`Remove ${line.name}`}
                            onClick={() => update(group.restaurantId, removeLine(group.lines, line.menuItemId))}
                            className="text-ink-mute hover:text-brand"
                            title="Remove item"
                          >
                            🗑
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>

                  <div className="mt-2 flex items-center justify-between text-sm">
                    <span className="text-ink-soft">Subtotal</span>
                    <span className="font-bold text-ink tabular">R{(foodSubtotalCents(group.lines) / 100).toFixed(2)}</span>
                  </div>

                  {closed ? (
                    <button
                      type="button"
                      disabled
                      title="Restaurant is closed"
                      className="mt-3 w-full cursor-not-allowed rounded-full bg-line-strong px-4 py-2 text-sm font-bold text-ink-mute"
                      data-testid={`checkout-disabled-${group.restaurantId}`}
                    >
                      Restaurant closed — checkout unavailable
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onCheckout(group.restaurantId)}
                      className="mt-3 w-full rounded-full bg-brand px-4 py-2 text-sm font-bold text-white hover:bg-brand-dark"
                      data-testid={`checkout-${group.restaurantId}`}
                    >
                      Checkout {group.name} ({cartItemCount(group.lines)})
                    </button>
                  )}
                  {groups.length > 1 ? (
                    <p className="mt-1 text-center text-[11px] text-ink-mute">Saved for later — checkout separately.</p>
                  ) : null}
                </section>
              );
            })
          )}
        </div>

        {groups.length > 0 ? (
          <footer className="border-t border-line px-4 py-3">
            <button
              type="button"
              onClick={() => {
                clearAllCarts(window.localStorage);
                setGroups([]);
                onChange();
              }}
              className="w-full rounded-full border border-line px-4 py-2 text-sm font-semibold text-ink-soft hover:bg-wash-2"
            >
              Clear all carts
            </button>
          </footer>
        ) : null}
      </aside>
    </div>
  );
}
