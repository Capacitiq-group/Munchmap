/**
 * Add-to-cart control (iteration-12 §3.4). Coquelicot circular "+" that
 * morphs into a quantity stepper once the item is in the cart. Disabled
 * (with reason tooltip) when the restaurant is closed or the item is
 * unavailable — the server remains authoritative at checkout.
 */
import { Button } from "@numo/ui";

export function AddToCartButton({
  quantity,
  disabled,
  disabledReason,
  onAdd,
  onIncrement,
  onDecrement,
  compact = false,
}: {
  /** Current quantity of this item in the cart (0 = not in cart). */
  quantity: number;
  disabled: boolean;
  disabledReason?: string;
  onAdd: () => void;
  onIncrement: () => void;
  onDecrement: () => void;
  compact?: boolean;
}) {
  const size = compact ? "h-8 w-8 text-sm" : "h-9 w-9 text-base";
  if (disabled) {
    return (
      <button
        type="button"
        disabled
        title={disabledReason ?? "Unavailable"}
        aria-label={disabledReason ?? "Unavailable"}
        className={`inline-flex ${size} items-center justify-center rounded-full bg-wash-2 text-ink-mute cursor-not-allowed`}
      >
        +
      </button>
    );
  }
  if (quantity <= 0) {
    return (
      <button
        type="button"
        onClick={onAdd}
        title="Add to cart"
        aria-label={`Add to cart`}
        className={`inline-flex ${size} items-center justify-center rounded-full bg-brand font-bold text-white shadow-sm transition hover:bg-brand-dark focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 active:scale-90`}
      >
        +
      </button>
    );
  }
  return (
    <span
      className={`inline-flex ${compact ? "h-8" : "h-9"} items-center gap-1 rounded-full bg-brand px-1 text-white shadow-sm`}
      data-testid="cart-stepper"
    >
      <button
        type="button"
        onClick={onDecrement}
        aria-label="Remove one"
        className={`inline-flex ${size} items-center justify-center rounded-full font-bold hover:bg-brand-dark`}
      >
        −
      </button>
      <span className="min-w-4 text-center text-sm font-bold tabular">{quantity}</span>
      <button
        type="button"
        onClick={onIncrement}
        aria-label="Add one"
        className={`inline-flex ${size} items-center justify-center rounded-full font-bold hover:bg-brand-dark`}
      >
        +
      </button>
    </span>
  );
}

/** Small fly-to-cart toast ("Added to cart"). Rendered by the host page. */
export function CartToast({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div
      role="status"
      className="fixed bottom-20 left-1/2 z-[60] -translate-x-1/2 rounded-full bg-brand px-4 py-2 text-sm font-semibold text-white shadow-lg md:bottom-8"
    >
      {message}
    </div>
  );
}

/** Header cart pill with Coquelicot count badge (pulses on change). */
export function CartBadge({ count, pulse, onClick }: { count: number; pulse: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="relative inline-flex items-center gap-2 rounded-full border border-white/30 px-3 py-1.5 text-sm font-semibold text-white hover:bg-white/10"
      aria-label={`Open cart — ${count} item${count === 1 ? "" : "s"}`}
      data-testid="header-cart"
    >
      <span aria-hidden>🛒</span>
      <span>Cart</span>
      {count > 0 ? (
        <span
          className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-brand px-1 text-xs font-bold text-white transition-transform ${pulse ? "scale-125" : "scale-100"}`}
          data-testid="cart-count"
        >
          {count}
        </span>
      ) : null}
    </button>
  );
}

export { Button };
