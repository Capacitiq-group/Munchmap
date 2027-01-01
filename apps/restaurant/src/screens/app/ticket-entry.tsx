/**
 * Shared ticket-entry form for the counter and waiter screens (iteration 3).
 * Picks menu items into a ticket, chooses a pay-at-till method (buttons
 * gated by the restaurant's pay_at_till / cash_at_till flags) and submits
 * through the till-order server function. Totals shown here are display
 * only — pricing and fees are always recomputed server-side by the domain
 * createOrder.
 */

import { useMemo, useState } from "react";
import { Button, Card, Money } from "@numo/ui";
function describeError(error: { code: string; details?: Record<string, string>; message?: string }): string {
  if (error.message) return error.message;
  if (error.details) return Object.values(error.details).join(" ");
  return `Something went wrong (${error.code}).`;
}
import type { FnError, OrderingMenuDto, TillOrderResultDto } from "../../lib/api-types.js";

export interface TicketLine {
  menuItemId: string;
  name: string;
  priceCents: number;
  quantity: number;
}

const TILL_METHODS = [
  { id: "till_cash", label: "Cash", requiresCashFlag: true },
  { id: "till_card", label: "Card", requiresCashFlag: false },
  { id: "till_wallet", label: "Wallet", requiresCashFlag: false },
  { id: "till_other", label: "Other", requiresCashFlag: false },
] as const;

export function TicketEntryForm({
  menu,
  tables,
  submitLabel,
  onSubmit,
}: {
  menu: OrderingMenuDto;
  tables?: { id: string; label: string }[];
  submitLabel: string;
  onSubmit: (input: { items: TillLineInput[]; tillMethod: string; tableLabel?: string }) => Promise<TillOrderResultDto>;
}) {
  const [lines, setLines] = useState<TicketLine[]>([]);
  const [tillMethod, setTillMethod] = useState<string>("");
  const [tableLabel, setTableLabel] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TillOrderResultDto | null>(null);

  const itemsByCategory = useMemo(() => {
    const map = new Map<string, OrderingMenuDto["items"]>();
    for (const item of menu.items) {
      const list = map.get(item.categoryId) ?? [];
      list.push(item);
      map.set(item.categoryId, list);
    }
    return map;
  }, [menu]);

  const totalCents = lines.reduce((sum, line) => sum + line.priceCents * line.quantity, 0);
  const itemCount = lines.reduce((sum, line) => sum + line.quantity, 0);
  const payAtTill = menu.flags.payAtTillEnabled;
  const canSubmit = lines.length > 0 && payAtTill && tillMethod !== "" && (!tables || tableLabel !== "");

  function addItem(itemId: string) {
    const item = menu.items.find((entry) => entry.id === itemId);
    if (!item) return;
    setLines((current) => {
      const existing = current.find((line) => line.menuItemId === item.id);
      if (existing) {
        return current.map((line) =>
          line.menuItemId === item.id && line.quantity < 99 ? { ...line, quantity: line.quantity + 1 } : line,
        );
      }
      return [...current, { menuItemId: item.id, name: item.name, priceCents: item.priceCents, quantity: 1 }];
    });
  }

  function bumpQuantity(menuItemId: string, delta: number) {
    setLines((current) =>
      current
        .map((line) =>
          line.menuItemId === menuItemId
            ? { ...line, quantity: Math.min(99, Math.max(0, line.quantity + delta)) }
            : line,
        )
        .filter((line) => line.quantity > 0),
    );
  }

  async function handleSubmit() {
    setSubmitting(true);
    setError(null);
    try {
      const submitted = await onSubmit({
        items: lines.map((line) => ({
          menuItemId: line.menuItemId,
          quantity: line.quantity,
        })),
        tillMethod,
        ...(tables ? { tableLabel } : {}),
      });
      setResult(submitted);
      setLines([]);
      setTillMethod("");
    } catch (submissionError) {
      const fnError = submissionError as { error?: FnError };
      setError(fnError?.error ? describeError(fnError.error) : "Something went wrong submitting the ticket.");
    } finally {
      setSubmitting(false);
    }
  }

  if (result) {
    return (
      <Card className="mt-6 dark:border-stone-800 dark:bg-stone-900">
        <div className="flex flex-col items-center gap-2 py-8 text-center">
          <div aria-hidden className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-2xl text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
            ✓
          </div>
          <p className="text-sm text-stone-500 dark:text-stone-400">Ticket sent to the kitchen</p>
          <p className="font-mono text-lg font-semibold text-stone-900 dark:text-stone-100">{result.orderReference}</p>
          <p className="text-sm text-stone-600 dark:text-stone-300">
            Total due at till: <Money cents={result.orderTotalCents} className="font-semibold" />
            {result.tableLabel ? ` · Table ${result.tableLabel}` : ""}
          </p>
          <Button variant="primary" className="mt-3" onClick={() => setResult(null)}>
            New order
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="flex flex-col gap-4">
        {menu.categories.map((category) => {
          const items = itemsByCategory.get(category.id) ?? [];
          if (items.length === 0) return null;
          return (
            <Card key={category.id} className="dark:border-stone-800 dark:bg-stone-900">
              <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">{category.name}</p>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => addItem(item.id)}
                    className="rounded-lg border border-stone-200 px-3 py-2 text-left transition hover:border-[#FF4000] hover:bg-emerald-50 dark:border-stone-700 dark:hover:border-emerald-500 dark:hover:bg-stone-800"
                  >
                    <span className="block truncate text-sm font-medium text-stone-800 dark:text-stone-100">
                      {item.name}
                    </span>
                    <Money cents={item.priceCents} className="text-xs text-stone-500 dark:text-stone-400" />
                  </button>
                ))}
              </div>
            </Card>
          );
        })}
        {menu.items.length === 0 ? (
          <Card className="dark:border-stone-800 dark:bg-stone-900">
            <p className="py-6 text-center text-sm text-stone-500 dark:text-stone-400">
              No available menu items yet — add items on the Menu page first.
            </p>
          </Card>
        ) : null}
      </div>

      <div className="flex flex-col gap-4">
        <Card className="dark:border-stone-800 dark:bg-stone-900">
          <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">
            Ticket {itemCount > 0 ? `(${itemCount})` : ""}
          </p>
          {lines.length === 0 ? (
            <p className="mt-2 text-sm text-stone-400">Tap menu items to add them.</p>
          ) : (
            <ul className="mt-2 flex flex-col gap-2">
              {lines.map((line) => (
                <li key={line.menuItemId} className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm text-stone-800 dark:text-stone-100">{line.name}</p>
                    <Money cents={line.priceCents * line.quantity} className="text-xs text-stone-500 dark:text-stone-400" />
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label={`Remove one ${line.name}`}
                      className="h-7 w-7 rounded-md border border-stone-300 text-sm dark:border-stone-600"
                      onClick={() => bumpQuantity(line.menuItemId, -1)}
                    >
                      −
                    </button>
                    <span className="w-6 text-center text-sm text-stone-800 dark:text-stone-100">{line.quantity}</span>
                    <button
                      type="button"
                      aria-label={`Add one ${line.name}`}
                      className="h-7 w-7 rounded-md border border-stone-300 text-sm dark:border-stone-600"
                      onClick={() => bumpQuantity(line.menuItemId, 1)}
                    >
                      +
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 flex items-center justify-between border-t border-stone-200 pt-2 dark:border-stone-700">
            <span className="text-sm font-medium text-stone-600 dark:text-stone-300">Display total</span>
            <Money cents={totalCents} className="font-semibold text-stone-900 dark:text-stone-100" />
          </div>
        </Card>

        {tables ? (
          <Card className="dark:border-stone-800 dark:bg-stone-900">
            <label htmlFor="table-picker" className="text-sm font-medium text-stone-700 dark:text-stone-200">
              Table
            </label>
            <select
              id="table-picker"
              value={tableLabel}
              onChange={(event) => setTableLabel(event.target.value)}
              className="mt-2 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-800"
            >
              <option value="">Pick a table…</option>
              {tables.map((table) => (
                <option key={table.id} value={table.label}>
                  {table.label}
                </option>
              ))}
            </select>
          </Card>
        ) : null}

        <Card className="dark:border-stone-800 dark:bg-stone-900">
          <p className="text-sm font-medium text-stone-700 dark:text-stone-200">Payment method at till</p>
          {!payAtTill ? (
            <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-900/30 dark:text-amber-200">
              Pay-at-till is switched off for this restaurant — enable it on the Website page (service
              toggles) to take counter or waiter tickets.
            </p>
          ) : (
            <div className="mt-2 grid grid-cols-2 gap-2">
              {TILL_METHODS.filter(
                (method) => !method.requiresCashFlag || menu.flags.cashAtTillEnabled,
              ).map((method) => (
                <button
                  key={method.id}
                  type="button"
                  onClick={() => setTillMethod(method.id)}
                  className={
                    tillMethod === method.id
                      ? "rounded-lg border-2 border-[#FF4000] bg-emerald-50 px-3 py-2 text-sm font-medium text-stone-900 dark:bg-stone-800 dark:text-stone-100"
                      : "rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-700 hover:bg-stone-100 dark:border-stone-600 dark:text-stone-200 dark:hover:bg-stone-800"
                  }
                >
                  {method.label}
                </button>
              ))}
            </div>
          )}
        </Card>

        {error ? (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">
            {error}
          </p>
        ) : null}

        <Button
          variant="primary"
          disabled={!canSubmit || submitting}
          onClick={() => void handleSubmit()}
        >
          {submitting ? "Sending…" : submitLabel}
        </Button>
      </div>
    </div>
  );
}

export interface TillLineInput {
  menuItemId: string;
  quantity: number;
}
