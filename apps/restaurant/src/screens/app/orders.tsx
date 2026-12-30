/**
 * Read-only order list for the signed-in user's restaurant, fetched server
 * side with the user's PocketBase token (rules decide read access).
 */

import { Card, Money, StatusBadge } from "@munchmap/ui";
import type { OrdersListDto } from "../../lib/api-types.js";

function formatUtc(value: string): string {
  return `${value.slice(0, 10)} ${value.slice(11, 16)} UTC`;
}

export function OrdersScreen({ data }: { data: OrdersListDto }) {
  return (
    <section>
      <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">Orders</h1>
      <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
        {data.restaurantName
          ? `Read-only list of orders placed with ${data.restaurantName}.`
          : "Read-only list of orders placed with your restaurant."}
      </p>

      {data.orders.length === 0 ? (
        <Card className="mt-6 dark:border-stone-800 dark:bg-stone-900">
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <div aria-hidden className="h-12 w-12 rounded-full border-2 border-dashed border-stone-300 dark:border-stone-600" />
            <p className="text-sm font-medium text-stone-700 dark:text-stone-200">No orders yet</p>
            <p className="max-w-sm text-sm text-stone-500 dark:text-stone-400">
              Orders placed through MunchMap will appear here as soon as your restaurant goes live.
            </p>
          </div>
        </Card>
      ) : (
        <Card className="mt-6 overflow-x-auto dark:border-stone-800 dark:bg-stone-900">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-xs uppercase tracking-wide text-stone-500 dark:border-stone-700 dark:text-stone-400">
                <th className="py-2 pr-4 font-medium">Order</th>
                <th className="py-2 pr-4 font-medium">Status</th>
                <th className="py-2 pr-4 font-medium">Payment</th>
                <th className="py-2 pr-4 font-medium">Total</th>
                <th className="py-2 font-medium">Submitted</th>
              </tr>
            </thead>
            <tbody>
              {data.orders.map((order) => (
                <tr key={order.id} className="border-b border-stone-100 last:border-0 dark:border-stone-800">
                  <td className="py-2 pr-4 font-mono text-xs text-stone-800 dark:text-stone-200">
                    {order.orderReference}
                  </td>
                  <td className="py-2 pr-4">
                    <StatusBadge status={order.status} />
                  </td>
                  <td className="py-2 pr-4">
                    <StatusBadge status={order.paymentStatus} />
                  </td>
                  <td className="py-2 pr-4">
                    <Money cents={order.orderTotalCents} className="text-stone-800 dark:text-stone-200" />
                  </td>
                  <td className="py-2 text-stone-600 dark:text-stone-300">
                    {order.submittedAt ? formatUtc(order.submittedAt) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </section>
  );
}
