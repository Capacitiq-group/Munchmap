import { useCallback, useEffect, useRef, useState } from "react";
import { Card, FeeLine, Money, StatusBadge } from "@munchmap/ui";
import { PB_COLLECTIONS } from "@munchmap/types";
import type PocketBase from "pocketbase";
import type { RecordModel } from "pocketbase";
import { getPb } from "../lib/pocketbase";
import { useCustomerAuth } from "../lib/auth";

export interface CustomerOrderRow {
  id: string;
  orderReference: string;
  restaurantName: string;
  status: string;
  deliveryMode: string;
  isCollection: boolean;
  collectionReference: string;
  submittedAt: string;
  foodSubtotalPreDiscountCents: number;
  discountTotalCents: number;
  deliveryCents: number;
  lowOrderFeeCents: number;
  coordinationFeeTotalCents: number;
  creditsAppliedCents: number;
  orderTotalCents: number;
}

const POLL_MS = 5000;

export function OrderStatusPage() {
  const { user } = useCustomerAuth();
  const [orders, setOrders] = useState<CustomerOrderRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const refresh = useCallback(async () => {
    const pb: PocketBase = getPb();
    if (!pb.authStore.isValid) return;
    setLoading(true);
    try {
      // The orders list rule already scopes to orders where the current
      // user is the champion or a participant — no client-side filtering.
      const records: RecordModel[] = await pb.collection(PB_COLLECTIONS.orders).getFullList({
        sort: "-submitted_at",
        expand: "restaurant",
        requestKey: null,
      });
      setOrders(records.map(mapOrderRow));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  // Depend on the stable user id (not the object identity) so the polling
  // effect never re-runs per render.
  const userId = user?.id ?? null;

  useEffect(() => {
    if (!userId) {
      setOrders([]);
      return;
    }
    void refresh();
    timer.current = setInterval(() => void refresh(), POLL_MS);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [userId, refresh]);

  if (!user) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-10">
        <Card className="text-center">
          <h1 className="text-xl font-semibold text-stone-800">Track your orders</h1>
          <p className="mx-auto mt-2 max-w-sm text-sm text-stone-500">
            Sign in to see your orders — the fee breakdown for each order is read from the order
            record the server wrote at checkout.
          </p>
          <div className="mt-4 flex justify-center gap-3">
            <a
              href="/sign-in"
              className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark"
            >
              Sign in
            </a>
            <a
              href="/register"
              className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
            >
              Create an account
            </a>
          </div>
        </Card>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-stone-800">My orders</h1>
        <span className="text-xs text-stone-400">
          {loading ? "Refreshing…" : `Polling every ${POLL_MS / 1000}s`}
        </span>
      </div>
      {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}

      <div className="mt-5 flex flex-col gap-4">
        {orders.length === 0 && !error ? (
          <Card>
            <p className="text-sm text-stone-500">No orders yet — place one from any restaurant page.</p>
          </Card>
        ) : null}
        {orders.map((order) => (
          <Card key={order.id} className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-mono font-semibold text-brand">{order.orderReference}</div>
                <div className="text-sm text-stone-600">
                  {order.restaurantName} · {order.deliveryMode === "collection" ? "Collection" : "Delivery"}
                  {order.submittedAt ? ` · ${new Date(order.submittedAt).toLocaleString()}` : ""}
                </div>
              </div>
              <StatusBadge status={order.status} />
            </div>

            {order.isCollection && order.collectionReference ? (
              <p className="rounded-lg bg-brand-soft px-3 py-2 text-sm text-brand">
                Collection reference: <span className="font-mono font-bold">{order.collectionReference}</span>
              </p>
            ) : null}

            {/* Fee breakdown straight from the order record's *_cents fields. */}
            <div className="border-t border-stone-200 pt-2">
              <FeeLine label="Food subtotal" cents={order.foodSubtotalPreDiscountCents} />
              {order.discountTotalCents > 0 ? (
                <FeeLine label="Discount" cents={-order.discountTotalCents} />
              ) : null}
              <FeeLine label="Delivery" cents={order.deliveryCents} />
              <FeeLine label="Low-order fee" cents={order.lowOrderFeeCents} />
              <FeeLine label="Coordination fees" cents={order.coordinationFeeTotalCents} />
              {order.creditsAppliedCents > 0 ? (
                <FeeLine label="Munch Credits applied" cents={-order.creditsAppliedCents} />
              ) : null}
              <div className="mt-1 flex items-center justify-between border-t border-stone-200 pt-2 font-semibold">
                <span className="text-stone-800">Total</span>
                <Money cents={order.orderTotalCents} className="text-brand" />
              </div>
            </div>
          </Card>
        ))}
      </div>
    </main>
  );
}

function mapOrderRow(record: RecordModel): CustomerOrderRow {
  const restaurant = record.expand?.restaurant as RecordModel | undefined;
  return {
    id: String(record.id),
    orderReference: String(record.order_reference ?? ""),
    restaurantName: restaurant ? String(restaurant.name ?? "Restaurant") : "Restaurant",
    status: String(record.status ?? ""),
    deliveryMode: String(record.delivery_mode ?? "collection"),
    isCollection: String(record.delivery_mode ?? "") === "collection",
    collectionReference: String(record.collection_reference ?? ""),
    submittedAt: String(record.submitted_at ?? ""),
    foodSubtotalPreDiscountCents: Number(record.food_subtotal_pre_discount_cents ?? 0),
    discountTotalCents: Number(record.discount_total_cents ?? 0),
    deliveryCents: Number(record.delivery_cents ?? 0),
    lowOrderFeeCents: Number(record.low_order_fee_cents ?? 0),
    coordinationFeeTotalCents: Number(record.coordination_fee_total_cents ?? 0),
    creditsAppliedCents: Number(record.credits_applied_cents ?? 0),
    orderTotalCents: Number(record.order_total_cents ?? 0),
  };
}
