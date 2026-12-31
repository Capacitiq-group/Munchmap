/**
 * Counter order entry (iteration 3): a simple till. Picks menu items into a
 * ticket, chooses the pay-at-till method (gated by the restaurant's flags)
 * and submits through the COUNTER channel — payment_collected_by is set to
 * restaurant_counter by the domain service and a kitchen ticket is created
 * automatically (KDS picks it up live).
 */

import { createCounterOrderFn } from "../../server/floor.js";
import { TicketEntryForm, type TillLineInput } from "./ticket-entry.js";
import type { FnResult, OrderingMenuDto, TillOrderResultDto } from "../../lib/api-types.js";

export function CounterScreen({ menu }: { menu: OrderingMenuDto | null }) {
  if (!menu) {
    return (
      <section>
        <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">Counter</h1>
        <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">
          The till menu could not be loaded — refresh the page.
        </p>
      </section>
    );
  }

  async function handleSubmit(input: { items: TillLineInput[]; tillMethod: string }): Promise<TillOrderResultDto> {
    const result: FnResult<TillOrderResultDto> = await createCounterOrderFn({ data: input });
    if (!result.ok) throw result;
    return result.data;
  }

  return (
    <section>
      <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">Counter</h1>
      <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
        Walk-in till — {menu.restaurantName}. Tickets land on the KDS board and in the orders list.
      </p>
      <TicketEntryForm menu={menu} submitLabel="Charge at till" onSubmit={handleSubmit} />
    </section>
  );
}
