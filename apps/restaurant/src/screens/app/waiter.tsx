/**
 * Waiter order entry (iteration 3): the counter till plus a table picker
 * (from the tables collection). Submitted on the WAITER channel; when an
 * open table_session exists for the chosen table, the order links to it.
 */

import { createWaiterOrderFn } from "../../server/floor.js";
import { TicketEntryForm, type TillLineInput } from "./ticket-entry.js";
import type { FnResult, OrderingMenuDto, TillOrderResultDto, TablesOverviewDto } from "../../lib/api-types.js";

export function WaiterScreen({
  menu,
  tables,
}: {
  menu: OrderingMenuDto | null;
  tables: TablesOverviewDto["tables"] | null;
}) {
  if (!menu) {
    return (
      <section>
        <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">Waiter</h1>
        <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">
          The floor menu could not be loaded — refresh the page.
        </p>
      </section>
    );
  }

  async function handleSubmit(input: {
    items: TillLineInput[];
    tillMethod: string;
    tableLabel?: string;
  }): Promise<TillOrderResultDto> {
    const result: FnResult<TillOrderResultDto> = await createWaiterOrderFn({ data: input });
    if (!result.ok) throw result;
    return result.data;
  }

  return (
    <section>
      <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">Waiter</h1>
      <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
        Table service — {menu.restaurantName}. Pick the table, build the ticket, charge at the till.
      </p>
      <TicketEntryForm
        menu={menu}
        tables={(tables ?? []).map((table) => ({ id: table.id, label: table.label }))}
        submitLabel="Send table ticket"
        onSubmit={handleSubmit}
      />
    </section>
  );
}
