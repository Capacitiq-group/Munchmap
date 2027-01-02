import { BRAND } from "@numo/ui";
/**
 * Table QR generation (iteration-7 §3). Renders the table's dine-in URL as a
 * scannable SVG data URL. URL shape: {NUMO_CUSTOMER_URL|app origin}/table/{tableId}
 * (established in iteration 6 — the customer app resolves it to the table's
 * session/menu flow).
 */

import { createServerFn } from "@tanstack/react-start";
import QRCode from "qrcode";

interface QrResult { ok: boolean; dataUrl?: string; targetUrl?: string; code?: string; message?: string }

export const tableQrFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { tableId: string })
  .handler(async ({ data }): Promise<QrResult> => {
    try {
      const { requireCapability } = await import("./fn-kit");
      const guard = await requireCapability("tables");
      const table = await guard.suPb.collection("tables").getOne(data.tableId, { requestKey: null });
      const origin = process.env.NUMO_CUSTOMER_URL ?? "http://localhost:3000";
      const targetUrl = `${origin.replace(/\/$/, "")}/table/${table.id}`;
      const dataUrl = await QRCode.toDataURL(targetUrl, {
        type: "image/png",
        width: 320,
        margin: 2,
        color: { dark: BRAND.colors.pennBlue, light: BRAND.colors.offWhite },
      });
      return { ok: true, dataUrl, targetUrl };
    } catch (error) {
      return { ok: false, code: "qr_failed", message: String((error as { message?: string }).message ?? error) };
    }
  });

/** All-tables payload for the printable sheet. */
export const tableQrSheetFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as Record<string, never>)
  .handler(async (): Promise<{ ok: boolean; tables?: Array<{ id: string; label: string; dataUrl: string }>; code?: string; message?: string }> => {
    try {
      const { requireCapability } = await import("./fn-kit");
      const guard = await requireCapability("tables");
      const tables = await guard.suPb.collection("tables").getFullList({
        filter: `restaurant = "${guard.restaurantId}" && is_active = true`,
        sort: "label",
        requestKey: null,
      });
      const origin = process.env.NUMO_CUSTOMER_URL ?? "http://localhost:3000";
      const out: Array<{ id: string; label: string; dataUrl: string }> = [];
      for (const t of tables) {
        const targetUrl = `${origin.replace(/\/$/, "")}/table/${t.id}`;
        out.push({
          id: t.id,
          label: String(t.label),
          dataUrl: await QRCode.toDataURL(targetUrl, { type: "image/png", width: 320, margin: 2, color: { dark: BRAND.colors.pennBlue, light: BRAND.colors.offWhite } }),
        });
      }
      return { ok: true, tables: out };
    } catch (error) {
      return { ok: false, code: "qr_failed", message: String((error as { message?: string }).message ?? error) };
    }
  });
