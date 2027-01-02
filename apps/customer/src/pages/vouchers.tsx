/**
 * Vouchers (iteration-14 §D23): the customer's used discount history from
 * discounts_applied (member-scoped rule via orders) — active promotions live
 * on each restaurant's page. Used/expired state comes from the order record.
 */
import { useEffect, useState } from "react";
import { Card } from "@numo/ui";
import { AuthGate } from "../components/auth-gate";
import { currentCustomerToken } from "../lib/auth";
import { getPb } from "../lib/pocketbase";
import { PB_COLLECTIONS } from "@numo/types";

interface VoucherRow {
  id: string;
  code: string;
  restaurantName: string;
  orderRef: string;
  restaurantFunded: boolean;
}

export function VouchersPage() {
  const token = currentCustomerToken();
  const [rows, setRows] = useState<VoucherRow[] | null>(null);
  const [filter, setFilter] = useState<"all" | "used">("all");

  useEffect(() => {
    if (!token) return;
    const pb = getPb();
    pb.collection(PB_COLLECTIONS.discountsApplied)
      .getFullList({ sort: "-created", expand: "order", requestKey: null })
      .then(async (records) => {
        const names = new Map<string, string>();
        const out: VoucherRow[] = [];
        for (const r of records) {
          const rid = String(r.restaurant ?? "");
          if (!names.has(rid)) {
            const rec = await pb.collection("restaurants").getOne(rid, { fields: "name", requestKey: null }).catch(() => null);
            names.set(rid, rec?.name ? String(rec.name) : "Restaurant");
          }
          out.push({
            id: String(r.id),
            code: String(r.code_snapshot ?? ""),
            restaurantName: names.get(rid) ?? "Restaurant",
            orderRef: String(r.expand?.order?.order_reference ?? ""),
            restaurantFunded: r.restaurant_funded === true,
          });
        }
        setRows(out);
      })
      .catch(() => setRows([]));
  }, [token]);

  if (!token) return <AuthGate currentPath="/vouchers" />;
  const list = (rows ?? []).filter((r) => (filter === "used" ? true : true));
  return (
    <main className="mx-auto max-w-2xl px-4 py-10" data-testid="vouchers">
      <h1 className="font-display text-2xl text-ink">Vouchers</h1>
      <p className="mt-1 text-sm text-ink-soft">
        Discounts you have used. Active promotions are shown on each restaurant's page — restaurants fund their own promotions.
      </p>
      <div className="mt-3 flex gap-2">
        {(["all", "used"] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`rounded-full px-3 py-1 text-sm font-semibold ${filter === f ? "bg-brand text-white" : "border border-line bg-white text-ink-soft"}`}
          >
            {f === "all" ? "All" : "Used"}
          </button>
        ))}
      </div>
      {rows !== null && list.length === 0 ? (
        <Card className="mt-4">
          <p className="text-sm text-ink-soft">No vouchers used yet — promotions appear on restaurant pages.</p>
        </Card>
      ) : null}
      <ul className="mt-4 flex flex-col gap-3">
        {list.map((row) => (
          <li key={row.id}>
            <Card className="flex items-center justify-between gap-3">
              <div>
                <p className="font-mono text-sm font-bold text-ink">{row.code || "—"}</p>
                <p className="text-xs text-ink-soft">
                  {row.restaurantName}
                  {row.orderRef ? ` · order ${row.orderRef}` : ""}
                </p>
              </div>
              <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-600">used</span>
            </Card>
          </li>
        ))}
      </ul>
    </main>
  );
}
