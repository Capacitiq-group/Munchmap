/**
 * QR table sessions (iteration 3): read-only view of the floor — tables plus
 * their table sessions (open/closed/expired) and the session participants.
 * Session creation is deferred to a later iteration; everything here reads
 * with the user's own token (member-guarded rules).
 */

import { Card } from "@munchmap/ui";
import type { TablesOverviewDto } from "../../lib/api-types.js";

function formatUtc(value: string | null): string {
  return value ? `${value.slice(0, 10)} ${value.slice(11, 16)} UTC` : "—";
}

const STATUS_STYLES: Record<string, string> = {
  open: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200",
  closed: "bg-stone-200 text-stone-600 dark:bg-stone-800 dark:text-stone-300",
  expired: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200",
};

export function TablesScreen({ data }: { data: TablesOverviewDto | null }) {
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

  return (
    <section>
      <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">Tables</h1>
      <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
        Read-only floor view — tables and their QR sessions. Session creation arrives in a later build.
      </p>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {data.tables.length === 0 ? (
          <Card className="dark:border-stone-800 dark:bg-stone-900 sm:col-span-2 lg:col-span-3">
            <p className="py-6 text-center text-sm text-stone-500 dark:text-stone-400">
              No tables yet — table setup arrives with the QR session flow.
            </p>
          </Card>
        ) : (
          data.tables.map((table) => {
            const openHere = openSessions.filter((session) => session.tableLabel === table.label);
            return (
              <Card key={table.id} className="dark:border-stone-800 dark:bg-stone-900">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">{table.label}</p>
                  <span className="text-xs text-stone-400">
                    {table.seats > 0 ? `${table.seats} seats` : ""}
                  </span>
                </div>
                <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
                  {table.isActive ? "Active" : "Inactive"}
                  {openHere.length > 0 ? ` · ${openHere.length} open session${openHere.length === 1 ? "" : "s"}` : ""}
                </p>
              </Card>
            );
          })
        )}
      </div>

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
              <p className="mt-2 text-xs font-medium uppercase tracking-wide text-stone-400">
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
