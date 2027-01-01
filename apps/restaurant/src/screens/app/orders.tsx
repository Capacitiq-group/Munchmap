import { BRAND } from "@numo/ui";
/**
 * Order intake (iteration 3 + iteration 6): incoming marketplace orders with
 * accept / reject, the status-flow buttons (confirmed → preparing → ready →
 * completed) and a detail drawer showing items, the integer-cents fee
 * breakdown, group-order participants, the delivery job status, the linked
 * table session and a PRINTABLE receipt (browser print; no server PDF).
 *
 * Iteration 6 adds search & filter: order-reference substring, date range
 * and status/channel facets applied by the ordersFn server function, with a
 * results-count line and the session-expired notice mapped from 401-class
 * errors (lib/routing.ts).
 *
 * Reads use the user's token; every status change goes through the
 * update-order-status server function (orders carry no client update rule —
 * they are financial records) and the list refreshes via router invalidation.
 */

import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { Button, Card, Money, StatusBadge, formatZar } from "@numo/ui";
import { orderDetailFn, updateOrderStatusFn } from "../../server/floor.js";
import { ordersFn } from "../../server/api.js";
import { orderStatusActions } from "../../lib/order-flow.js";
import {
  buildOrderFilters,
  describeFilterResults,
  hasActiveFilters,
  ORDER_CHANNEL_LABELS,
  ORDER_CHANNELS,
  ORDER_STATUSES,
} from "../../lib/order-filters.js";
import { SESSION_EXPIRED_MESSAGE, isSessionExpiredCode } from "../../lib/routing.js";
import type { OrderDetailDto, OrdersFilteredDto, OrdersListDto } from "../../lib/api-types.js";
import type { FnError } from "../../lib/api-types.js";

function formatUtc(value: string): string {
  return `${value.slice(0, 10)} ${value.slice(11, 16)} UTC`;
}

const CHANNEL_LABELS: Record<string, string> = ORDER_CHANNEL_LABELS;

function FeeLineRow({ label, cents, muted = false }: { label: string; cents: number; muted?: boolean }) {
  return (
    <div className="flex items-center justify-between py-0.5">
      <span className={muted ? "text-xs text-stone-400" : "text-sm text-stone-600 dark:text-stone-300"}>{label}</span>
      <Money cents={cents} className={muted ? "text-xs text-stone-400" : "text-sm text-stone-700 dark:text-stone-200"} />
    </div>
  );
}

function Drawer({
  detail,
  error,
  busyStatus,
  restaurantName,
  onAdvance,
  onClose,
}: {
  detail: OrderDetailDto | null;
  error: string | null;
  busyStatus: string | null;
  restaurantName: string | null;
  onAdvance: (status: string, reason?: string) => void;
  onClose: () => void;
}) {
  const [rejectReason, setRejectReason] = useState("");
  const [showRejectInput, setShowRejectInput] = useState(false);

  const actions = detail ? orderStatusActions(detail.status, detail.deliveryMode) : [];
  const isReject = (status: string) => status === "cancelled";

  function printReceipt() {
    window.print();
  }

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-stone-900/40" role="dialog" aria-modal="true">
      <div
        className="flex h-full w-full max-w-lg flex-col overflow-y-auto bg-white p-6 shadow-xl dark:bg-stone-900"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="font-mono text-sm text-stone-500 dark:text-stone-400">
              {detail?.orderReference ?? "…"}
            </p>
            <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
              {detail ? CHANNEL_LABELS[detail.channel] ?? detail.channel : "Order"}
            </h2>
          </div>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>

        {error ? (
          <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">
            {error}
          </p>
        ) : null}

        {detail ? (
          <div className="mt-4 flex flex-col gap-5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={detail.status} />
              <StatusBadge status={detail.paymentStatus} />
              {detail.isGroupOrder ? (
                <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-medium text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-200">
                  Group order
                </span>
              ) : null}
              {detail.deliveryJob ? (
                <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-800 dark:bg-sky-900/40 dark:text-sky-200">
                  Delivery: {detail.deliveryJob.status.replace(/_/g, " ")}
                </span>
              ) : null}
              <span className="text-xs text-stone-400">
                {detail.submittedAt ? `Submitted ${formatUtc(detail.submittedAt)}` : ""}
              </span>
            </div>

            {detail.collectionReference ? (
              <p className="text-sm text-stone-600 dark:text-stone-300">
                Collection reference:{" "}
                <span className="font-mono font-medium">{detail.collectionReference}</span>
              </p>
            ) : null}

            {detail.tableSession ? (
              <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:bg-emerald-900/20 dark:text-emerald-200">
                Table <span className="font-semibold">{detail.tableSession.tableLabel}</span> · session{" "}
                {detail.tableSession.status}
              </p>
            ) : null}

            <div className="rounded-lg border border-stone-200 dark:border-stone-700">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-stone-200 text-xs uppercase tracking-wide text-stone-400 dark:border-stone-700">
                    <th className="px-3 py-2 font-medium">Item</th>
                    <th className="px-3 py-2 font-medium">Qty</th>
                    <th className="px-3 py-2 text-right font-medium">Line</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.items.map((item) => (
                    <tr key={item.id} className="border-b border-stone-100 last:border-0 dark:border-stone-800">
                      <td className="px-3 py-2">
                        <p className="text-stone-800 dark:text-stone-100">{item.name}</p>
                        {item.participantName ? (
                          <p className="text-xs text-stone-400">for {item.participantName}</p>
                        ) : null}
                        {item.notes ? <p className="text-xs italic text-stone-400">“{item.notes}”</p> : null}
                      </td>
                      <td className="px-3 py-2 text-stone-600 dark:text-stone-300">×{item.quantity}</td>
                      <td className="px-3 py-2 text-right">
                        <Money cents={item.lineTotalCents} className="text-stone-800 dark:text-stone-200" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="rounded-lg border border-stone-200 px-3 py-2 dark:border-stone-700">
              <FeeLineRow label="Food subtotal" cents={detail.fees.foodSubtotalPreDiscountCents} />
              {detail.fees.discountTotalCents > 0 ? (
                <FeeLineRow label="Discount (restaurant-funded)" cents={-detail.fees.discountTotalCents} />
              ) : null}
              {detail.fees.deliveryCents > 0 ? (
                <FeeLineRow label="Delivery" cents={detail.fees.deliveryCents} />
              ) : null}
              {detail.fees.lowOrderFeeCents > 0 ? (
                <FeeLineRow label="Low-order fee" cents={detail.fees.lowOrderFeeCents} />
              ) : null}
              {detail.fees.coordinationFeeTotalCents > 0 ? (
                <FeeLineRow label="Coordination fees" cents={detail.fees.coordinationFeeTotalCents} />
              ) : null}
              {detail.fees.creditsAppliedCents > 0 ? (
                <FeeLineRow label="Numo Credits tendered" cents={-detail.fees.creditsAppliedCents} />
              ) : null}
              {detail.fees.deliveryProcessingFeeCents > 0 ? (
                <FeeLineRow
                  label="Payment processing fee (delivery)"
                  cents={detail.fees.deliveryProcessingFeeCents}
                />
              ) : null}
              <div className="mt-1 border-t border-stone-200 pt-2 dark:border-stone-700">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-stone-900 dark:text-stone-100">Order total</span>
                  <Money cents={detail.fees.orderTotalCents} className="font-semibold text-stone-900 dark:text-stone-100" />
                </div>
              </div>
            </div>

            {detail.participants.length > 0 ? (
              <div className="rounded-lg border border-stone-200 px-3 py-2 dark:border-stone-700">
                <p className="text-xs font-medium uppercase tracking-wide text-stone-400">
                  Participants ({detail.participants.length})
                </p>
                <table className="mt-2 w-full text-left text-sm">
                  <thead>
                    <tr className="text-xs text-stone-400">
                      <th className="py-1 font-medium">Name</th>
                      <th className="py-1 font-medium">Low-order share</th>
                      <th className="py-1 text-right font-medium">Owes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.participants.map((participant) => (
                      <tr key={participant.id}>
                        <td className="py-1 text-stone-700 dark:text-stone-200">{participant.displayName}</td>
                        <td className="py-1">
                          {participant.lowOrderFeeShareCents > 0 ? (
                            <Money cents={participant.lowOrderFeeShareCents} className="text-stone-500" />
                          ) : (
                            <span className="text-stone-400">—</span>
                          )}
                        </td>
                        <td className="py-1 text-right">
                          <Money cents={participant.participantTotalCents} className="text-stone-800 dark:text-stone-200" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}

            {detail.delivery ? (
              <div className="rounded-lg border border-stone-200 px-3 py-2 text-sm dark:border-stone-700">
                <p className="text-xs font-medium uppercase tracking-wide text-stone-400">Delivery</p>
                <p className="mt-1 text-stone-700 dark:text-stone-200">
                  {detail.delivery.contactName} · {detail.delivery.contactPhone}
                </p>
                <p className="text-stone-600 dark:text-stone-300">
                  {detail.delivery.addressLine1}
                  {detail.delivery.suburb ? `, ${detail.delivery.suburb}` : ""}, {detail.delivery.city}
                </p>
                {detail.delivery.notes ? (
                  <p className="mt-1 text-xs italic text-stone-400">“{detail.delivery.notes}”</p>
                ) : null}
              </div>
            ) : null}

            {/* printable receipt — hidden on screen, the ONLY visible content
                in the @media print stylesheet (styles.css). Browser print via
                window.print(); no server PDF is generated. */}
            <div className="border-t border-stone-200 pt-4 dark:border-stone-700 print:hidden">
              <Button variant="secondary" onClick={printReceipt} disabled={!detail}>
                Print receipt
              </Button>
              <p className="mt-1 text-xs text-stone-400">
                Uses your browser's print dialog — the receipt below is the printed page.
              </p>
            </div>
            <div className="hidden print:block">
              <ReceiptPrint detail={detail} restaurantName={restaurantName} />
            </div>

            {actions.length > 0 ? (
              <div className="border-t border-stone-200 pt-4 dark:border-stone-700">
                {showRejectInput ? (
                  <div className="mb-3">
                    <label htmlFor="reject-reason" className="text-xs font-medium text-stone-500 dark:text-stone-400">
                      Cancellation note (recorded on the order when a refund is due)
                    </label>
                    <input
                      id="reject-reason"
                      value={rejectReason}
                      onChange={(event) => setRejectReason(event.target.value)}
                      className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-800"
                      placeholder="e.g. Sold out — refund required"
                    />
                    <div className="mt-2 flex gap-2">
                      <Button
                        variant="primary"
                        disabled={busyStatus !== null}
                        onClick={() => {
                          onAdvance("cancelled", rejectReason);
                          setShowRejectInput(false);
                        }}
                      >
                        {busyStatus === "cancelled" ? "Rejecting…" : "Confirm rejection"}
                      </Button>
                      <Button variant="secondary" onClick={() => setShowRejectInput(false)}>
                        Back
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {actions.map((action) =>
                      isReject(action.status) ? (
                        <Button key={action.status} variant="secondary" onClick={() => setShowRejectInput(true)}>
                          {action.label}
                        </Button>
                      ) : (
                        <Button
                          key={action.status}
                          variant="primary"
                          disabled={busyStatus !== null}
                          onClick={() => onAdvance(action.status)}
                        >
                          {busyStatus === action.status ? "Saving…" : action.label}
                        </Button>
                      ),
                    )}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        ) : !error ? (
          <p className="mt-6 text-sm text-stone-500 dark:text-stone-400">Loading order…</p>
        ) : null}
      </div>
    </div>
  );
}

/** Printable receipt body (iteration 6) — rendered only for print output. */
function ReceiptPrint({
  detail,
  restaurantName,
}: {
  detail: OrderDetailDto | null;
  restaurantName: string | null;
}) {
  if (!detail) return null;
  return (
    <div className="receipt-print p-4 text-black">
      <div className="receipt-band mb-3 flex justify-center bg-brand-dark py-3">
        <img src={BRAND.assets.logo} alt="NUMO" width={56} height={56} />
      </div>
      <p className="text-center text-lg font-bold">{restaurantName || "Restaurant"}</p>
      <p className="mt-1 text-center text-xs uppercase tracking-wide text-[#FF4000]">Receipt · NUMO</p>
      <p className="mt-2 text-center font-mono text-sm">{detail.orderReference}</p>
      <p className="text-center text-xs">
        {detail.submittedAt ? formatUtc(detail.submittedAt) : ""} · {detail.channel.replace(/_/g, " ")}
        {detail.tableSession ? ` · Table ${detail.tableSession.tableLabel}` : ""}
      </p>

      <table className="mt-4 w-full text-left text-sm">
        <thead>
          <tr className="border-b border-black">
            <th className="py-1">Item</th>
            <th className="py-1">Qty</th>
            <th className="py-1 text-right">Line</th>
          </tr>
        </thead>
        <tbody>
          {detail.items.map((item) => (
            <tr key={item.id} className="border-b border-dotted border-neutral-400">
              <td className="py-1">
                {item.name}
                {item.participantName ? <span className="text-xs"> ({item.participantName})</span> : null}
                {item.notes ? <span className="block text-xs italic">“{item.notes}”</span> : null}
              </td>
              <td className="py-1">×{item.quantity}</td>
              <td className="py-1 text-right">{formatZar(item.lineTotalCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-3 ml-auto w-56 text-sm">
        <div className="flex justify-between py-0.5">
          <span>Food subtotal</span>
          <span>{formatZar(detail.fees.foodSubtotalPreDiscountCents)}</span>
        </div>
        {detail.fees.discountTotalCents > 0 ? (
          <div className="flex justify-between py-0.5">
            <span>Discount (restaurant-funded)</span>
            <span>{formatZar(-detail.fees.discountTotalCents)}</span>
          </div>
        ) : null}
        {detail.fees.deliveryCents > 0 ? (
          <div className="flex justify-between py-0.5">
            <span>Delivery</span>
            <span>{formatZar(detail.fees.deliveryCents)}</span>
          </div>
        ) : null}
        {detail.fees.lowOrderFeeCents > 0 ? (
          <div className="flex justify-between py-0.5">
            <span>Low-order fee</span>
            <span>{formatZar(detail.fees.lowOrderFeeCents)}</span>
          </div>
        ) : null}
        {detail.fees.coordinationFeeTotalCents > 0 ? (
          <div className="flex justify-between py-0.5">
            <span>Coordination fees</span>
            <span>{formatZar(detail.fees.coordinationFeeTotalCents)}</span>
          </div>
        ) : null}
        {detail.fees.creditsAppliedCents > 0 ? (
          <div className="flex justify-between py-0.5">
            <span>Numo Credits tendered</span>
            <span>{formatZar(-detail.fees.creditsAppliedCents)}</span>
          </div>
        ) : null}
        {detail.fees.deliveryProcessingFeeCents > 0 ? (
          <div className="flex justify-between py-0.5">
            <span>Payment processing fee</span>
            <span>{formatZar(detail.fees.deliveryProcessingFeeCents)}</span>
          </div>
        ) : null}
        <div className="mt-1 flex justify-between border-t border-black pt-1 font-bold">
          <span>Order total</span>
          <span>{formatZar(detail.fees.orderTotalCents)}</span>
        </div>
      </div>

      <p className="mt-4 text-center text-xs">Payment: {detail.paymentStatus.replace(/_/g, " ")} · {detail.currency}</p>
      <p className="text-center text-xs">Thank you for ordering on NUMO.</p>
    </div>
  );
}

export function OrdersScreen({ data }: { data: OrdersListDto }) {
  const router = useRouter();
  const refresh = () => void router.invalidate(); // re-runs the route loader

  const [detail, setDetail] = useState<OrderDetailDto | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [busyStatus, setBusyStatus] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);

  // iteration 6: search & filter (server-applied via ordersFn).
  const [query, setQuery] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState("");
  const [channel, setChannel] = useState("");
  const [filtered, setFiltered] = useState<OrdersFilteredDto | null>(null);
  const [filterError, setFilterError] = useState<string | null>(null);
  const [filtering, setFiltering] = useState(false);

  async function applyFilters() {
    const built = buildOrderFilters({ query, from, to, status, channel });
    if (!built.ok) {
      setFilterError(built.error);
      return;
    }
    setFilterError(null);
    setFiltering(true);
    const result = await ordersFn({ data: built.filters });
    setFiltering(false);
    if (!result.ok) {
      setFilterError(
        isSessionExpiredCode(result.error.code) ? SESSION_EXPIRED_MESSAGE : describeError(result.error),
      );
      return;
    }
    setFiltered(result.data);
  }

  function clearFilters() {
    setQuery("");
    setFrom("");
    setTo("");
    setStatus("");
    setChannel("");
    setFilterError(null);
    setFiltered(null);
  }

  const view = filtered ?? { ...data, total: data.orders.length };
  const activeFilters = hasActiveFilters({
    query: query.trim(),
    from: from.trim(),
    to: to.trim(),
    status,
    channel,
  });

  function openDrawer(orderId: string) {
    setDetail(null);
    setDetailError(null);
    setBusyStatus(null);
    orderDetailFn({ data: { orderId } }).then((result) => {
      if (result.ok) {
        setDetail(result.data);
      } else {
        setDetailError(describeError(result.error));
      }
    });
  }

  async function advance(orderId: string, status: string, reason?: string) {
    setBusyStatus(status);
    setRowError(null);
    setDetailError(null);
    const result = await updateOrderStatusFn({ data: { orderId, status, ...(reason ? { reason } : {}) } });
    setBusyStatus(null);
    if (!result.ok) {
      const message = describeError(result.error);
      if (detail) setDetailError(message);
      else setRowError(message);
      return;
    }
    if (detail && detail.id === orderId) {
      const refreshed = await orderDetailFn({ data: { orderId } });
      if (refreshed.ok) setDetail(refreshed.data);
    }
    refresh();
  }

  return (
    <section>
      <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">Orders</h1>
      <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
        {data.restaurantName
          ? `Incoming orders for ${data.restaurantName} — accept, prepare and complete.`
          : "Incoming orders — accept, prepare and complete."}
      </p>

      {/* search & filter (iteration 6) */}
      <Card className="mt-4 dark:border-stone-800 dark:bg-stone-900">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="text-sm">
            <span className="mb-1 block font-medium text-stone-600 dark:text-stone-300">Search reference</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="e.g. MM-2F8A"
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-800"
            />
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium text-stone-600 dark:text-stone-300">From</span>
            <input
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-800"
            />
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium text-stone-600 dark:text-stone-300">To</span>
            <input
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-800"
            />
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium text-stone-600 dark:text-stone-300">Status</span>
            <select
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-800"
            >
              <option value="">All statuses</option>
              {ORDER_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {value.replace(/_/g, " ")}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium text-stone-600 dark:text-stone-300">Channel</span>
            <select
              value={channel}
              onChange={(event) => setChannel(event.target.value)}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-800"
            >
              <option value="">All channels</option>
              {ORDER_CHANNELS.map((value) => (
                <option key={value} value={value}>
                  {ORDER_CHANNEL_LABELS[value]}
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-end gap-2">
            <Button variant="primary" onClick={() => void applyFilters()} disabled={filtering}>
              {filtering ? "Searching…" : "Apply filters"}
            </Button>
            {activeFilters || filtered ? (
              <Button variant="secondary" onClick={clearFilters} disabled={filtering}>
                Clear
              </Button>
            ) : null}
          </div>
        </div>
        <p className="mt-2 text-xs text-stone-500 dark:text-stone-400">
          {filtered ? describeFilterResults(filtered.total) : `${view.orders.length} recent order${view.orders.length === 1 ? "" : "s"} (latest 50).`}
        </p>
      </Card>

      {filterError ? (
        <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-900/30 dark:text-amber-200">
          {filterError}
        </p>
      ) : null}

      {rowError ? (
        <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">
          {rowError}
        </p>
      ) : null}

      {view.orders.length === 0 ? (
        <Card className="mt-6 dark:border-stone-800 dark:bg-stone-900">
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <div aria-hidden className="h-12 w-12 rounded-full border-2 border-dashed border-stone-300 dark:border-stone-600" />
            <p className="text-sm font-medium text-stone-700 dark:text-stone-200">No orders yet</p>
            <p className="max-w-sm text-sm text-stone-500 dark:text-stone-400">
              Orders from NUMO, the counter and waiter entry will appear here.
            </p>
          </div>
        </Card>
      ) : (
        <Card className="mt-6 overflow-x-auto dark:border-stone-800 dark:bg-stone-900">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-xs uppercase tracking-wide text-stone-500 dark:border-stone-700 dark:text-stone-400">
                <th className="py-2 pr-4 font-medium">Order</th>
                <th className="py-2 pr-4 font-medium">Channel</th>
                <th className="py-2 pr-4 font-medium">Status</th>
                <th className="py-2 pr-4 font-medium">Total</th>
                <th className="py-2 pr-4 font-medium">Submitted</th>
                <th className="py-2 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {view.orders.map((order) => {
                const actions = orderStatusActions(order.status, order.deliveryMode);
                return (
                  <tr key={order.id} className="border-b border-stone-100 last:border-0 dark:border-stone-800">
                    <td className="py-2 pr-4">
                      <button
                        type="button"
                        className="font-mono text-xs text-stone-800 underline decoration-dotted hover:text-[#FF4000] dark:text-stone-200"
                        onClick={() => openDrawer(order.id)}
                      >
                        {order.orderReference}
                      </button>
                      {order.isGroupOrder ? (
                        <span className="ml-2 rounded-full bg-indigo-100 px-1.5 py-0.5 text-[10px] font-medium text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-200">
                          group
                        </span>
                      ) : null}
                      {order.deliveryJobStatus ? (
                        <p className="text-[10px] uppercase tracking-wide text-stone-400">
                          job: {order.deliveryJobStatus.replace(/_/g, " ")}
                        </p>
                      ) : null}
                    </td>
                    <td className="py-2 pr-4 text-stone-600 dark:text-stone-300">
                      {CHANNEL_LABELS[order.channel] ?? order.channel}
                    </td>
                    <td className="py-2 pr-4">
                      <StatusBadge status={order.status} />
                    </td>
                    <td className="py-2 pr-4">
                      <Money cents={order.orderTotalCents} className="text-stone-800 dark:text-stone-200" />
                    </td>
                    <td className="py-2 pr-4 text-stone-600 dark:text-stone-300">
                      {order.submittedAt ? formatUtc(order.submittedAt) : "—"}
                    </td>
                    <td className="py-2">
                      <div className="flex flex-wrap gap-1">
                        {actions.length > 0 ? (
                          actions.map((action) =>
                            action.status === "cancelled" ? (
                              <button
                                key={action.status}
                                type="button"
                                disabled={busyStatus !== null}
                                className="rounded-lg border border-red-300 px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-900/30"
                                onClick={() => void advance(order.id, action.status)}
                              >
                                {action.label}
                              </button>
                            ) : (
                              <button
                                key={action.status}
                                type="button"
                                disabled={busyStatus !== null}
                                className="rounded-lg border border-stone-300 px-2 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50 dark:border-stone-600 dark:text-stone-200 dark:hover:bg-stone-800"
                                onClick={() => void advance(order.id, action.status)}
                              >
                                {action.label}
                              </button>
                            ),
                          )
                        ) : (
                          <button
                            type="button"
                            className="rounded-lg px-2 py-1 text-xs font-medium text-stone-500 underline decoration-dotted dark:text-stone-400"
                            onClick={() => openDrawer(order.id)}
                          >
                            Details
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}

      {detail || detailError ? (
        <Drawer
          detail={detail}
          error={detailError}
          busyStatus={busyStatus}
          restaurantName={data.restaurantName}
          onClose={() => {
            setDetail(null);
            setDetailError(null);
          }}
          onAdvance={(status, reason) => {
            if (detail) void advance(detail.id, status, reason);
          }}
        />
      ) : null}
    </section>
  );
}

export function describeError(error: FnError): string {
  if (error.message) return error.message;
  if (error.details) return Object.values(error.details).join(" ");
  switch (error.code) {
    case "invalid_credentials":
      return SESSION_EXPIRED_MESSAGE;
    case "forbidden":
      return "You don't have permission for that action (owner role required).";
    case "invalid_status_transition":
      return "That status change isn't allowed from the order's current state.";
    default:
      return `Something went wrong (${error.code}).`;
  }
}
