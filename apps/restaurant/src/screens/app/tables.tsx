/**
 * Tables + QR sessions (iteration 6): full floor management — create/edit
 * tables (label, seats), the QR target URL per table (/table/<id>, text +
 * link; the QR IMAGE is deferred) and session control: staff opens a session
 * per table and closes it when the party leaves. Open sessions list their
 * participants AND the orders linked to the session with their items.
 *
 * Writes: saveTableFn (create is a superuser write after the membership
 * guard because tables.createRule is null; edit keeps the owner-guarded user
 * token), openTableSessionFn / closeTableSessionFn (table_sessions rows are
 * also created/updated server-side after the guard). Everything reads with
 * the user's own token (member-guarded rules).
 */

import { useRouter } from "@tanstack/react-router";
import { useState } from "react";

/** Printable A4 sheet of all table QR codes (iteration-7 §3). */
function PrintSheetButton() {
  const [busy, setBusy] = useState(false);
  const printAll = async () => {
    setBusy(true);
    try {
      const result = await tableQrSheetFn({ data: {} });
      if (!result.ok || !result.tables) return;
      const win = window.open("", "_blank");
      if (!win) return;
      win.document.write(
        `<html><head><title>Table QR codes</title><style>body{font-family:sans-serif;padding:24px}.cards{display:grid;grid-template-columns:repeat(4,1fr);gap:16px}.card{border:1px solid #DCDCE0;border-radius:10px;padding:16px;text-align:center;page-break-inside:avoid}.card img{width:140px;height:140px}.card p{font-size:14px;font-weight:600;margin:8px 0 0}@media print{.noprint{display:none}}</style></head><body><h1>Table QR codes</h1><div class="cards">` +
        result.tables
          .map((t) => `<div class="card"><img src="${t.dataUrl}" alt="QR for table ${t.label}"/><p>${t.label}</p></div>`)
          .join("") +
        `</div><script>window.onload=()=>window.print()<\/script></body></html>`,
      );
      win.document.close();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button variant="secondary" onClick={() => void printAll()} disabled={busy} className="noprint">
      {busy ? "Preparing…" : "Print QR sheet (all tables)"}
    </Button>
  );
}
import { Button, Card } from "@numo/ui";
import { closeTableSessionFn, openTableSessionFn, saveTableFn, tablesOverviewFn } from "../../server/ops.js";
import { tableQrFn, tableQrSheetFn } from "../../server/qr.js";
import { tableUrl } from "../../lib/table-sessions.js";
import { describeError } from "./orders.js";
import type { FnResult, SaveTableDto, SessionOrderDto, TablesOverviewDto } from "../../lib/api-types.js";

function formatUtc(value: string | null): string {
  return value ? `${value.slice(0, 10)} ${value.slice(11, 16)} UTC` : "—";
}

const STATUS_STYLES: Record<string, string> = {
  open: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200",
  closed: "bg-stone-200 text-stone-600 dark:bg-stone-800 dark:text-stone-300",
  expired: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200",
};

function QrLink({ table }: { table: TablesOverviewDto["tables"][number] }) {
  // The customer-app origin may not be configured — fall back to the
  // relative path so the target is still copyable/displayable. The QR IMAGE
  // renders on demand via tableQrFn (iteration-7 §3).
  const href = table.qrTargetUrl ?? tableUrl("", table.id);
  const [qr, setQr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const showQr = async () => {
    setBusy(true);
    try {
      const result = await tableQrFn({ data: { tableId: table.id } });
      if (result.ok && result.dataUrl) setQr(result.dataUrl);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-2 rounded-lg bg-stone-50 px-2 py-1.5 dark:bg-stone-800/60">
      <p className="text-[10px] font-medium uppercase tracking-wide text-stone-400">QR target</p>
      <a
        href={href}
        className="mt-0.5 block truncate font-mono text-xs text-[#FF4000] underline decoration-dotted hover:text-[#FF4000]-dark dark:text-emerald-300"
        title={href}
      >
        {href}
      </a>
      {qr ? (
        <img src={qr} alt={`QR code for table ${table.label}`} className="mt-2 h-28 w-28 rounded border border-stone-200 bg-white" />
      ) : (
        <Button variant="ghost" className="mt-1 !px-2 !py-0.5 text-xs" onClick={() => void showQr()} disabled={busy}>
          {busy ? "Rendering…" : "Show QR image"}
        </Button>
      )}
    </div>
  );
}

function SessionOrders({ orders }: { orders: SessionOrderDto[] }) {
  if (orders.length === 0) {
    return <p className="mt-2 text-xs text-stone-400">No orders on this session yet.</p>;
  }
  return (
    <ul className="mt-2 flex flex-col gap-2">
      {orders.map((order) => (
        <li key={order.id} className="rounded-lg border border-stone-200 px-2 py-1.5 dark:border-stone-700">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs text-stone-600 dark:text-stone-300">{order.orderReference}</span>
            <span className="text-[10px] uppercase tracking-wide text-stone-400">{order.status.replace(/_/g, " ")}</span>
          </div>
          {order.items.length === 0 ? (
            <p className="mt-1 text-xs text-stone-400">No item lines.</p>
          ) : (
            <ul className="mt-1 flex flex-col">
              {order.items.map((item, index) => (
                <li key={`${order.id}-${index}`} className="text-xs text-stone-600 dark:text-stone-300">
                  <span className="font-medium">
                    {item.quantity}× {item.name}
                  </span>
                  {item.participantName ? <span className="text-stone-400"> · {item.participantName}</span> : null}
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}

interface TableFormState {
  tableId: string | null;
  label: string;
  seats: string;
}

const EMPTY_FORM: TableFormState = { tableId: null, label: "", seats: "4" };

export function TablesScreen({ data }: { data: TablesOverviewDto | null }) {
  const router = useRouter();
  const refresh = () => void router.invalidate();

  const [form, setForm] = useState<TableFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [formNotice, setFormNotice] = useState<string | null>(null);
  const [savingTable, setSavingTable] = useState(false);
  const [busySessionId, setBusySessionId] = useState<string | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);

  if (!data) {
    return (
      <section>
        <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">Tables</h1>
        <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">
          The floor view could not be loaded — refresh the page.
        </p>
      </section>
    );
  }

  const openSessions = data.sessions.filter((session) => session.status === "open");
  const pastSessions = data.sessions.filter((session) => session.status !== "open");

  async function handleSaveTable(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);
    setFormNotice(null);
    setSavingTable(true);
    const result: FnResult<SaveTableDto> = await saveTableFn({
      data: {
        ...(form.tableId ? { tableId: form.tableId } : {}),
        label: form.label,
        seats: Number(form.seats),
      },
    });
    setSavingTable(false);
    if (!result.ok) {
      setFormError(describeError(result.error));
      return;
    }
    setForm(EMPTY_FORM);
    setFormNotice(`Table "${result.data.label}" saved — QR target ${result.data.qrTargetUrl ?? `table/${result.data.tableId}`}`);
    refresh();
  }

  function startEdit(table: TablesOverviewDto["tables"][number]) {
    setForm({ tableId: table.id, label: table.label, seats: String(table.seats || 4) });
    setFormError(null);
    setFormNotice(null);
  }

  async function handleOpenSession(table: TablesOverviewDto["tables"][number]) {
    setSessionError(null);
    setBusySessionId(table.id);
    const result = await openTableSessionFn({ data: { tableId: table.id } });
    setBusySessionId(null);
    if (!result.ok) {
      setSessionError(describeError(result.error));
      return;
    }
    refresh();
  }

  async function handleCloseSession(sessionId: string) {
    setSessionError(null);
    setBusySessionId(sessionId);
    const result = await closeTableSessionFn({ data: { sessionId } });
    setBusySessionId(null);
    if (!result.ok) {
      setSessionError(describeError(result.error));
      return;
    }
    refresh();
  }

  return (
    <section>
      <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">Tables</h1>
      <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
        Floor manager — set up tables, open a QR session when a party sits down and close it when they leave.
      </p>

      {formError ? (
        <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">
          {formError}
        </p>
      ) : null}
      {formNotice ? (
        <p className="mt-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200">
          {formNotice}
        </p>
      ) : null}
      {sessionError ? (
        <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">
          {sessionError}
        </p>
      ) : null}

      {/* create / edit form */}
      <Card className="mt-6 dark:border-stone-800 dark:bg-stone-900">
        <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
          {form.tableId ? `Edit table ${form.label || ""}` : "Add a table"}
        </h2>
        <form onSubmit={(event) => void handleSaveTable(event)} className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-sm">
            <span className="mb-1 block font-medium text-stone-600 dark:text-stone-300">Table name</span>
            <input
              value={form.label}
              maxLength={40}
              onChange={(event) => setForm((current) => ({ ...current, label: event.target.value }))}
              placeholder="e.g. Table 1, Window booth"
              className="w-48 rounded-lg border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-800"
            />
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium text-stone-600 dark:text-stone-300">Seats</span>
            <input
              value={form.seats}
              inputMode="numeric"
              onChange={(event) => setForm((current) => ({ ...current, seats: event.target.value.replace(/\D/g, "") }))}
              className="w-24 rounded-lg border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-800"
            />
          </label>
          <Button type="submit" disabled={savingTable}>
            {savingTable ? "Saving…" : form.tableId ? "Save table" : "Add table"}
          </Button>
          {form.tableId ? (
            <Button variant="secondary" onClick={() => setForm(EMPTY_FORM)}>
              Cancel edit
            </Button>
          ) : null}
        </form>
        <p className="mt-2 text-xs text-stone-400">
          Each table gets a QR target at /table/&lt;id&gt; — customers scan it to join the table's session. The printed
          QR image is deferred; the link below is ready for your QR generator.
        </p>
      </Card>
      <PrintSheetButton />


      {/* floor */}
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {data.tables.length === 0 ? (
          <Card className="dark:border-stone-800 dark:bg-stone-900 sm:col-span-2 lg:col-span-3">
            <p className="py-6 text-center text-sm text-stone-500 dark:text-stone-400">
              No tables yet — add your first table above.
            </p>
          </Card>
        ) : (
          data.tables.map((table) => {
            const openHere = openSessions.filter((session) => session.tableLabel === table.label);
            return (
              <Card key={table.id} className="dark:border-stone-800 dark:bg-stone-900">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">{table.label}</p>
                  <span className="text-xs text-stone-400">{table.seats > 0 ? `${table.seats} seats` : ""}</span>
                </div>
                <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
                  {table.isActive ? "Active" : "Inactive"}
                  {openHere.length > 0 ? ` · ${openHere.length} open session${openHere.length === 1 ? "" : "s"}` : ""}
                </p>
                <QrLink table={table} />
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button variant="secondary" onClick={() => startEdit(table)}>
                    Edit
                  </Button>
                  {openHere.length === 0 ? (
                    <Button variant="primary" disabled={busySessionId !== null} onClick={() => void handleOpenSession(table)}>
                      {busySessionId === table.id ? "Opening…" : "Open session"}
                    </Button>
                  ) : null}
                </div>
              </Card>
            );
          })
        )}
      </div>

      {/* open sessions */}
      <h2 className="mt-8 text-base font-semibold text-stone-900 dark:text-stone-100">Open sessions</h2>
      {openSessions.length === 0 ? (
        <p className="mt-2 text-sm text-stone-500 dark:text-stone-400">No open sessions right now.</p>
      ) : (
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          {openSessions.map((session) => (
            <Card key={session.id} className="dark:border-stone-800 dark:bg-stone-900">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">{session.tableLabel}</p>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[session.status] ?? "bg-stone-200 text-stone-600"}`}
                >
                  {session.status}
                </span>
              </div>
              <p className="mt-1 text-xs text-stone-400">Opened {formatUtc(session.openedAt)}</p>

              <p className="mt-3 text-xs font-medium uppercase tracking-wide text-stone-400">
                Participants ({session.participants.length})
              </p>
              {session.participants.length === 0 ? (
                <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">Nobody has joined yet.</p>
              ) : (
                <ul className="mt-1 flex flex-col">
                  {session.participants.map((participant) => (
                    <li key={participant.id} className="flex items-center justify-between text-sm">
                      <span className="text-stone-700 dark:text-stone-200">{participant.displayName}</span>
                      <span className="text-xs text-stone-400">joined {formatUtc(participant.joinedAt)}</span>
                    </li>
                  ))}
                </ul>
              )}

              <p className="mt-3 text-xs font-medium uppercase tracking-wide text-stone-400">
                Orders on this session ({session.orders.length})
              </p>
              <SessionOrders orders={session.orders} />

              <div className="mt-3">
                <Button variant="danger" disabled={busySessionId !== null} onClick={() => void handleCloseSession(session.id)}>
                  {busySessionId === session.id ? "Closing…" : "Close session"}
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {pastSessions.length > 0 ? (
        <details className="mt-6">
          <summary className="cursor-pointer text-sm font-medium text-stone-500 dark:text-stone-400">
            Past sessions ({pastSessions.length})
          </summary>
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {pastSessions.map((session) => (
              <li key={session.id} className="flex items-center justify-between text-stone-600 dark:text-stone-300">
                <span>
                  {session.tableLabel} · {session.status}
                </span>
                <span className="text-xs text-stone-400">
                  {formatUtc(session.openedAt)} → {formatUtc(session.closedAt)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
