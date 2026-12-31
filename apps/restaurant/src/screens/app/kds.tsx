/**
 * KDS — kitchen ticket board (iteration 3).
 *
 * REALTIME CHOICE (documented): the board runs a browser-side PocketBase
 * client (`pocketbase` SDK) authenticated with the signed-in user's own
 * token, delivered by the kdsBootstrapFn server function after the session
 * cookie check. The client subscribes to `kitchen_tickets` filtered by this
 * restaurant (`pb.collection('kitchen_tickets').subscribe('*', …,
 * { filter })`) and advances tickets directly with
 * `pb.collection('kitchen_tickets').update(id, { status })` — the
 * collection's update rule is exactly the member guard plus a field lock on
 * `order`/`items_snapshot`, so the user's token is sufficient for status
 * changes and every rule still evaluates server-side. (The SSE alternative
 * was rejected as more moving parts for the same guarantees.) If realtime
 * drops, the board degrades to manual refresh.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import PocketBase from "pocketbase";
import { PB_COLLECTIONS } from "@munchmap/types";
import { Card } from "@munchmap/ui";
import { kdsCanAdvance, kdsColumnForStatus, kdsNextStatus, KDS_COLUMNS, type KdsColumnId } from "../../lib/kds-logic.js";
import type { KdsBootstrapDto, KdsTicketDto } from "../../lib/api-types.js";

function parseItems(value: unknown): KdsTicketDto["items"] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is Record<string, unknown> => typeof entry === "object" && entry !== null)
    .map((entry) => ({
      participant: String(entry.participant ?? ""),
      name: String(entry.name ?? ""),
      quantity: Number(entry.quantity ?? 1),
      notes: String(entry.notes ?? ""),
    }));
}

function upsertTicket(current: KdsTicketDto[], incoming: KdsTicketDto): KdsTicketDto[] {
  const index = current.findIndex((ticket) => ticket.id === incoming.id);
  if (index === -1) return [incoming, ...current];
  const next = [...current];
  next[index] = incoming;
  return next;
}

export function KdsScreen({ bootstrap }: { bootstrap: KdsBootstrapDto | null }) {
  const [tickets, setTickets] = useState<KdsTicketDto[]>(bootstrap?.tickets ?? []);
  const [connected, setConnected] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [advancingId, setAdvancingId] = useState<string | null>(null);
  const pbRef = useRef<PocketBase | null>(null);

  const byColumn = useMemo(() => {
    const map = new Map<KdsColumnId, KdsTicketDto[]>(
      KDS_COLUMNS.map((column) => [column.id, [] as KdsTicketDto[]]),
    );
    for (const ticket of tickets) {
      const column = kdsColumnForStatus(ticket.status);
      if (column) map.get(column)!.push(ticket);
    }
    for (const column of KDS_COLUMNS) {
      map.get(column.id)!.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    }
    return map;
  }, [tickets]);

  useEffect(() => {
    if (!bootstrap) return;
    // Client-side PocketBase browser client with the user's own token (see
    // module header for the rationale).
    const pb = new PocketBase(bootstrap.browserUrl);
    pb.autoCancellation(false);
    pb.authStore.save(bootstrap.token, null);
    pbRef.current = pb;

    let cancelled = false;
    const timeout = setTimeout(() => {
      void pb
        .collection(PB_COLLECTIONS.kitchenTickets)
        .subscribe(
          "*",
          (event) => {
            const record = event.record as unknown as Record<string, unknown>;
            const ticket: KdsTicketDto = {
              id: String(record.id ?? ""),
              orderId: String(record.order ?? ""),
              status: String(record.status ?? "queued"),
              createdAt: String(record.created ?? ""),
              items: parseItems(record.items_snapshot),
            };
            if (!ticket.id) return;
            if (event.action === "delete") {
              if (!cancelled) setTickets((current) => current.filter((entry) => entry.id !== ticket.id));
            } else {
              if (!cancelled) setTickets((current) => upsertTicket(current, ticket));
            }
          },
          { filter: `restaurant = "${bootstrap.restaurantId}"` },
        )
        .then(() => {
          if (!cancelled) setConnected(true);
        })
        .catch(() => {
          if (!cancelled) setConnected(false);
        });
    }, 0);

    return () => {
      cancelled = true;
      clearTimeout(timeout);
      pb.collection(PB_COLLECTIONS.kitchenTickets).unsubscribe("*").catch(() => undefined);
      pb.authStore.clear();
      pbRef.current = null;
    };
  }, [bootstrap]);

  async function refresh() {
    if (!bootstrap) return;
    setRefreshing(true);
    setError(null);
    try {
      const pb = pbRef.current;
      if (!pb) return;
      const rows = await pb.collection(PB_COLLECTIONS.kitchenTickets).getFullList({
        filter: `restaurant = "${bootstrap.restaurantId}"`,
        sort: "-created",
        requestKey: null,
      });
      setTickets(
        rows.map((row) => {
          const record = row as unknown as Record<string, unknown>;
          return {
            id: row.id,
            orderId: String(record.order ?? ""),
            status: String(record.status ?? "queued"),
            createdAt: String(record.created ?? ""),
            items: parseItems(record.items_snapshot),
          };
        }),
      );
    } catch {
      setError("Could not refresh tickets.");
    } finally {
      setRefreshing(false);
    }
  }

  async function advance(ticket: KdsTicketDto) {
    const next = kdsNextStatus(ticket.status);
    const pb = pbRef.current;
    if (!next || !pb) return;
    setAdvancingId(ticket.id);
    setError(null);
    try {
      // Direct status update with the user's token — the collection's update
      // rule (member guard + order/items_snapshot lock) governs it.
      await pb.collection(PB_COLLECTIONS.kitchenTickets).update(ticket.id, { status: next });
      setTickets((current) => upsertTicket(current, { ...ticket, status: next }));
    } catch {
      setError("The board rule rejected that update — refresh and try again.");
      void refresh();
    } finally {
      setAdvancingId(null);
    }
  }

  if (!bootstrap) {
    return (
      <section>
        <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">Kitchen</h1>
        <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">
          The KDS board could not be loaded — refresh the page.
        </p>
      </section>
    );
  }

  return (
    <section>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">Kitchen</h1>
          <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
            Live ticket queue — tap a ticket to advance it.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-stone-400">
            {connected ? "Live" : "Connecting…"}
          </span>
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={refreshing}
            className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-100 disabled:opacity-50 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800"
          >
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>

      {error ? (
        <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">
          {error}
        </p>
      ) : null}

      <div className="mt-6 grid gap-4 md:grid-cols-4">
        {KDS_COLUMNS.map((column) => {
          const columnTickets = byColumn.get(column.id) ?? [];
          return (
            <div key={column.id} className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-stone-700 dark:text-stone-200">{column.label}</h2>
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${column.accent}`}>
                  {columnTickets.length}
                </span>
              </div>
              {columnTickets.length === 0 ? (
                <Card className="dark:border-stone-800 dark:bg-stone-900">
                  <p className="py-4 text-center text-xs text-stone-400">—</p>
                </Card>
              ) : (
                columnTickets.map((ticket) => {
                  const canAdvance = kdsCanAdvance(ticket.status);
                  const next = kdsNextStatus(ticket.status);
                  return (
                    <button
                      key={ticket.id}
                      type="button"
                      onClick={() => void advance(ticket)}
                      disabled={!canAdvance || advancingId !== null}
                      className={
                        "rounded-xl border border-stone-200 bg-white p-3 text-left shadow-sm transition dark:border-stone-700 dark:bg-stone-900 " +
                        (canAdvance
                          ? "hover:border-brand hover:shadow-md dark:hover:border-emerald-500"
                          : "opacity-70")
                      }
                    >
                      <p className="text-xs uppercase tracking-wide text-stone-400">
                        {ticket.createdAt.slice(11, 16)} UTC
                        {next ? ` · tap → ${next.replace(/_/g, " ")}` : " · done"}
                      </p>
                      <ul className="mt-1 flex flex-col">
                        {ticket.items.map((item, index) => (
                          <li key={`${ticket.id}-${index}`} className="text-sm text-stone-800 dark:text-stone-100">
                            <span className="font-medium">
                              {item.quantity}× {item.name}
                            </span>
                            {item.participant ? (
                              <span className="text-xs text-stone-400"> · {item.participant}</span>
                            ) : null}
                            {item.notes ? (
                              <span className="block text-xs italic text-stone-400">“{item.notes}”</span>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                      {advancingId === ticket.id ? (
                        <p className="mt-1 text-xs text-stone-400">Advancing…</p>
                      ) : null}
                    </button>
                  );
                })
              )}
            </div>
          );
        })}
      </div>

      <p className="mt-6 text-xs text-stone-400">
        Voided tickets are removed from the board. Tickets are created automatically by counter and
        waiter orders.
      </p>
    </section>
  );
}
