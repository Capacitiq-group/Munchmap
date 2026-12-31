/**
 * Floor-ops server functions (iteration 3): ordering menu for the till
 * screens, tables + open sessions view, and the KDS realtime bootstrap.
 *
 * Reads use the user's own token — tables, table_sessions,
 * table_session_participants and kitchen_tickets all carry member-guarded
 * list rules. KDS additionally returns the user's own PocketBase token and
 * the browser URL so the client can subscribe to kitchen_tickets realtime
 * and push status advances directly: the collection's update rule is exactly
 * the member guard plus a field lock (order + items_snapshot immutable), so
 * the user's token is sufficient and rules stay enforced server-side.
 */

import { createServerFn } from "@tanstack/react-start";
import { PB_COLLECTIONS } from "@munchmap/types";
import type { KdsBootstrapDto, KdsTicketDto, OrderingMenuDto, TablesOverviewDto } from "../lib/api-types.js";
import { GuardError, bool, fnError, fnOk, num, parseJson, requireMembership, str, toFnError } from "./fn-kit.js";

// ---------------------------------------------------------------------------
// ordering menu (counter / waiter pickers — available items only)
// ---------------------------------------------------------------------------

export const orderingMenuFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<import("../lib/api-types.js").FnResult<OrderingMenuDto>> => {
    try {
      const guard = await requireMembership();
      const categoryRows = await guard.userPb
        .collection(PB_COLLECTIONS.menuCategories)
        .getFullList({
          filter: `restaurant = "${guard.restaurantId}" && is_active = true`,
          sort: "display_order,name",
          requestKey: null,
        });
      const itemRows = await guard.userPb
        .collection(PB_COLLECTIONS.menuItems)
        .getFullList({
          filter: `restaurant = "${guard.restaurantId}" && is_available = true`,
          sort: "name",
          requestKey: null,
        });

      const restaurant = await guard.suPb
        .collection(PB_COLLECTIONS.restaurants)
        .getOne(guard.restaurantId, { requestKey: null });
      const r = restaurant as unknown as Record<string, unknown>;

      return fnOk({
        restaurantName: str(r, "name"),
        flags: {
          deliveryEnabled: bool(r, "delivery_enabled"),
          collectionEnabled: bool(r, "collection_enabled"),
          deliveryMode: str(r, "delivery_mode"),
          dineInEnabled: bool(r, "dine_in_enabled"),
          payAtTillEnabled: bool(r, "pay_at_till_enabled"),
          cashAtTillEnabled: bool(r, "cash_at_till_enabled"),
          groupOrderEnabled: bool(r, "group_order_enabled"),
        },
        categories: categoryRows.map((row) => ({
          id: row.id,
          name: str(row as unknown as Record<string, unknown>, "name"),
        })),
        items: itemRows
          .filter((row) => num(row as unknown as Record<string, unknown>, "price_cents") > 0)
          .map((row) => {
            const r2 = row as unknown as Record<string, unknown>;
            return {
              id: row.id,
              categoryId: str(r2, "category"),
              name: str(r2, "name"),
              priceCents: num(r2, "price_cents"),
            };
          }),
      });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  },
);

// ---------------------------------------------------------------------------
// tables + open sessions (read-only; session creation deferred)
// ---------------------------------------------------------------------------

export const tablesOverviewFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<import("../lib/api-types.js").FnResult<TablesOverviewDto>> => {
    try {
      const guard = await requireMembership();
      const tableRows = await guard.userPb
        .collection(PB_COLLECTIONS.tables)
        .getFullList({
          filter: `restaurant = "${guard.restaurantId}"`,
          sort: "label",
          requestKey: null,
        });
      const sessionRows = await guard.userPb
        .collection(PB_COLLECTIONS.tableSessions)
        .getFullList({
          filter: `restaurant = "${guard.restaurantId}"`,
          sort: "-opened_at",
          requestKey: null,
        });
      const sessionIds = sessionRows.map((s) => s.id);
      const participantRows = sessionIds.length
        ? await guard.userPb
            .collection(PB_COLLECTIONS.tableSessionParticipants)
            .getFullList({
              filter: sessionIds.map((id) => `table_session = "${id}"`).join(" || "),
              sort: "joined_at",
              requestKey: null,
            })
        : [];

      const tableLabels = new Map(
        tableRows.map((t) => [t.id, str(t as unknown as Record<string, unknown>, "label")]),
      );
      const participantsBySession = new Map<string, { id: string; displayName: string; joinedAt: string | null }[]>();
      for (const row of participantRows) {
        const r = row as unknown as Record<string, unknown>;
        const sessionId = str(r, "table_session");
        const list = participantsBySession.get(sessionId) ?? [];
        list.push({
          id: row.id,
          displayName: str(r, "display_name", "Guest"),
          joinedAt: r.joined_at ? String(r.joined_at) : null,
        });
        participantsBySession.set(sessionId, list);
      }

      return fnOk({
        tables: tableRows.map((row) => {
          const r = row as unknown as Record<string, unknown>;
          return {
            id: row.id,
            label: str(r, "label"),
            seats: num(r, "seats"),
            isActive: r.is_active !== false,
          };
        }),
        sessions: sessionRows.map((row) => {
          const r = row as unknown as Record<string, unknown>;
          return {
            id: row.id,
            tableLabel: tableLabels.get(str(r, "table")) ?? "Unknown table",
            status: str(r, "status"),
            openedAt: r.opened_at ? String(r.opened_at) : null,
            closedAt: r.closed_at ? String(r.closed_at) : null,
            participants: participantsBySession.get(row.id) ?? [],
          };
        }),
      });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  },
);

// ---------------------------------------------------------------------------
// KDS realtime bootstrap
// ---------------------------------------------------------------------------

export const kdsBootstrapFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<import("../lib/api-types.js").FnResult<KdsBootstrapDto>> => {
    try {
      const guard = await requireMembership();
      const ticketRows = await guard.userPb
        .collection(PB_COLLECTIONS.kitchenTickets)
        .getFullList({
          filter: `restaurant = "${guard.restaurantId}"`,
          sort: "-created",
          requestKey: null,
        });

      const tickets: KdsTicketDto[] = ticketRows.map((row) => {
        const r = row as unknown as Record<string, unknown>;
        const snapshot = parseJson(r.items_snapshot);
        return {
          id: row.id,
          orderId: str(r, "order"),
          status: str(r, "status", "queued"),
          createdAt: row.created,
          items: Array.isArray(snapshot)
            ? snapshot
                .filter((e): e is Record<string, unknown> => typeof e === "object" && e !== null)
                .map((e) => ({
                  participant: str(e, "participant"),
                  name: str(e, "name"),
                  quantity: num(e, "quantity", 1),
                  notes: str(e, "notes"),
                }))
            : [],
        };
      });

      return fnOk({
        // Browser-visible PocketBase URL + the user's own token: the client
        // subscribes to kitchen_tickets and advances ticket statuses directly
        // (member-guarded update rule; order/items_snapshot stay locked).
        browserUrl: guard.deps.api.getBrowserPocketbaseUrl(),
        token: guard.session.token,
        restaurantId: guard.restaurantId,
        tickets,
      });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  },
);
