/**
 * Floor-ops server functions (iteration 3 + iteration 6): ordering menu for
 * the till screens, tables CRUD + open sessions view (now with per-session
 * orders and their items), session open/close, and the KDS realtime
 * bootstrap.
 *
 * Reads use the user's own token where the collection's list rule allows it —
 * tables, table_sessions, table_session_participants, kitchen_tickets, orders
 * and order_items all carry member-guarded list rules. Tables and
 * table_sessions have createRule = null (staff cannot create them directly),
 * so their writes run on the superuser client strictly AFTER the session +
 * membership guard — the same model as the other locked collections. KDS
 * additionally returns the user's own PocketBase token and the browser URL so
 * the client can subscribe to kitchen_tickets realtime and push status
 * advances directly: the collection's update rule is exactly the member guard
 * plus a field lock (order + items_snapshot immutable), so the user's token
 * is sufficient and rules stay enforced server-side.
 */

import { createServerFn } from "@tanstack/react-start";
import { PB_COLLECTIONS } from "@numo/types";
import type {
  CloseSessionDto,
  KdsBootstrapDto,
  KdsTicketDto,
  OpenSessionDto,
  OrderingMenuDto,
  SaveTableDto,
  SessionOrderDto,
  TablesOverviewDto,
} from "../lib/api-types.js";
import { requireCapability, GuardError, bool, fnError, fnOk, num, parseJson, requireMembership, str, toFnError } from "./fn-kit.js";
import { sessionStateFromStatus, tableSessionTransition, tableUrl } from "../lib/table-sessions.js";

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
// tables CRUD + sessions (iteration 6)
// ---------------------------------------------------------------------------

/**
 * Customer-app origin for QR targets. Optional env — when absent the portal
 * displays the relative /table/<id> path and the QR image stays deferred.
 */
function customerOrigin(): string | null {
  const value = process.env.NUMO_CUSTOMER_URL?.trim();
  return value ? value.replace(/\/+$/, "") : null;
}

const TABLE_LABEL_MAX = 40;
const SEATS_MAX = 99;

export const saveTableFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { tableId?: string; label: string; seats: number })
  .handler(async ({ data }): Promise<import("../lib/api-types.js").FnResult<SaveTableDto>> => {
    try {
      const guard = await requireCapability("tables_edit");
      const label = str(data as unknown as Record<string, unknown>, "label").trim();
      const seats = Number(data.seats);
      if (!label || label.length > TABLE_LABEL_MAX) {
        return fnError("invalid_input", { label: `Table names are 1–${TABLE_LABEL_MAX} characters.` });
      }
      if (!Number.isInteger(seats) || seats < 1 || seats > SEATS_MAX) {
        return fnError("invalid_input", { seats: `Seats must be between 1 and ${SEATS_MAX}.` });
      }

      const payload = { restaurant: guard.restaurantId, label, seats };
      let tableId: string;
      const editing = typeof data.tableId === "string" && data.tableId.length > 0;
      if (editing) {
        // tables.updateRule is the owner guard — the user's token enforces it.
        try {
          await guard.userPb.collection(PB_COLLECTIONS.tables).update(data.tableId as string, payload);
          tableId = data.tableId as string;
        } catch (error) {
          if ((error as { status?: number }).status === 404) return fnError("not_found");
          return await toFnError(error);
        }
      } else {
        // tables.createRule is null — superuser write strictly after the
        // membership guard (same model as the other locked collections).
        // The (restaurant, label) unique index rejects duplicates.
        try {
          const created = await guard.suPb.collection(PB_COLLECTIONS.tables).create(payload);
          tableId = created.id;
        } catch (error) {
          if ((error as { status?: number }).status === 400) {
            return fnError("invalid_input", { label: "A table with this name already exists." });
          }
          return await toFnError(error);
        }
      }
      const origin = customerOrigin();
      return fnOk({ saved: true, tableId, label, qrTargetUrl: tableUrl(origin ?? "", tableId) || null });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  });

export const openTableSessionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { tableId: string })
  .handler(async ({ data }): Promise<import("../lib/api-types.js").FnResult<OpenSessionDto>> => {
    try {
      const guard = await requireMembership();
      // The table must belong to this restaurant (read with the user's token
      // so the member guard decides).
      const table = await guard.userPb
        .collection(PB_COLLECTIONS.tables)
        .getOne(data.tableId, { requestKey: null })
        .catch(() => null);
      if (!table) {
        return fnError("not_found", { table: "That table doesn't exist on your floor." });
      }

      // State machine pre-check against any existing session for this table.
      const existing = await guard.suPb
        .collection(PB_COLLECTIONS.tableSessions)
        .getFirstListItem(`table = "${data.tableId}"`, { sort: "-opened_at", requestKey: null })
        .catch(() => null);
      const transition = tableSessionTransition(
        sessionStateFromStatus(existing ? str(existing as unknown as Record<string, unknown>, "status") : null),
        "open",
      );
      if (!transition.ok) {
        if (transition.code === "already_open") {
          return fnError("session_already_open", {
            table: "This table already has an open session — close it first.",
          });
        }
        return fnError("invalid_input", { table: "This table can't open a session right now." });
      }

      const openedAt = new Date().toISOString().replace("T", " ");
      // table_sessions.createRule is null — superuser write after the guard.
      const created = await guard.suPb.collection(PB_COLLECTIONS.tableSessions).create({
        restaurant: guard.restaurantId,
        table: data.tableId,
        status: "open",
        opened_at: openedAt,
      });
      return fnOk({ sessionId: created.id, status: "open", openedAt });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  });

export const closeTableSessionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { sessionId: string })
  .handler(async ({ data }): Promise<import("../lib/api-types.js").FnResult<CloseSessionDto>> => {
    try {
      const guard = await requireMembership();
      const session = await guard.userPb
        .collection(PB_COLLECTIONS.tableSessions)
        .getOne(data.sessionId, { requestKey: null })
        .catch(() => null);
      if (!session) {
        return fnError("not_found", { session: "That session doesn't exist." });
      }
      const record = session as unknown as Record<string, unknown>;
      const transition = tableSessionTransition(sessionStateFromStatus(str(record, "status")), "close");
      if (!transition.ok) {
        return fnError("not_open", { session: "Only an open session can be closed." });
      }
      const closedAt = new Date().toISOString().replace("T", " ");
      await guard.suPb.collection(PB_COLLECTIONS.tableSessions).update(data.sessionId, {
        status: "closed",
        closed_at: closedAt,
      });
      return fnOk({ closed: true, sessionId: data.sessionId, closedAt });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  });

// ---------------------------------------------------------------------------
// tables + sessions overview (read; session creation via the fns above)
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

      // Iteration 6: open sessions also show the orders linked to them with
      // their items (grouped per participant). Orders + order_items list
      // rules are the member guard — the user's token suffices.
      const openSessionIds = sessionRows
        .filter((s) => str(s as unknown as Record<string, unknown>, "status") === "open")
        .map((s) => s.id);
      const ordersBySession = new Map<string, SessionOrderDto[]>();
      if (openSessionIds.length) {
        const orderRows = await guard.userPb
          .collection(PB_COLLECTIONS.orders)
          .getFullList({
            filter: openSessionIds.map((id) => `table_session = "${id}"`).join(" || "),
            sort: "-created",
            requestKey: null,
          });
        const orderIds = orderRows.map((o) => o.id);
        const itemRows = orderIds.length
          ? await guard.userPb
              .collection(PB_COLLECTIONS.orderItems)
              .getFullList({
                filter: orderIds.map((id) => `order = "${id}"`).join(" || "),
                sort: "created",
                requestKey: null,
              })
          : [];
        // order_items carry a participant RELATION — resolve the display
        // names through order_participants (same mapping as order detail).
        const participantRows = orderIds.length
          ? await guard.userPb
              .collection(PB_COLLECTIONS.orderParticipants)
              .getFullList({
                filter: orderIds.map((id) => `order = "${id}"`).join(" || "),
                sort: "created",
                requestKey: null,
              })
          : [];
        const participantNames = new Map(
          participantRows.map((row) => [
            row.id,
            str(row as unknown as Record<string, unknown>, "display_name", "Guest"),
          ]),
        );
        const itemsByOrder = new Map<string, SessionOrderDto["items"]>();
        for (const row of itemRows) {
          const r = row as unknown as Record<string, unknown>;
          const orderId = str(r, "order");
          const list = itemsByOrder.get(orderId) ?? [];
          list.push({
            participantName: participantNames.get(str(r, "participant")) ?? "Guest",
            name: str(r, "name"),
            quantity: num(r, "quantity", 1),
          });
          itemsByOrder.set(orderId, list);
        }
        for (const order of orderRows) {
          const r = order as unknown as Record<string, unknown>;
          const sessionId = str(r, "table_session");
          const list = ordersBySession.get(sessionId) ?? [];
          list.push({
            id: order.id,
            orderReference: str(r, "order_reference"),
            status: str(r, "status"),
            items: itemsByOrder.get(order.id) ?? [],
          });
          ordersBySession.set(sessionId, list);
        }
      }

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

      const origin = customerOrigin();
      return fnOk({
        tables: tableRows.map((row) => {
          const r = row as unknown as Record<string, unknown>;
          return {
            id: row.id,
            label: str(r, "label"),
            seats: num(r, "seats"),
            isActive: r.is_active !== false,
            qrTargetUrl: tableUrl(origin ?? "", row.id) || null,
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
            orders: ordersBySession.get(row.id) ?? [],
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
