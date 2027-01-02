import { BRAND } from "@numo/ui";
/**
 * website_leads creation — the ONE write path for every marketing form.
 *
 * The collection's rules are ALL null (never public writes), so this server
 * function is the only door: it rate-limits per ip_hash (5/hour), answers a
 * friendly "already received" success for same email+type within 10 minutes,
 * validates the payload (lib/leads.ts), then creates the row with a
 * superuser client. The staff notification email is best-effort — a Resend
 * failure (or no RESEND_API_KEY) logs and NEVER fails the form.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getRequest } from "@tanstack/react-start/server";
import { getPocketbaseEnv, sendEmail } from "@numo/api";
import { getSuperuserClient } from "@numo/types";
import { PB_COLLECTIONS } from "@numo/types";
import {
  buildLeadRecord,
  consumeLeadAttempt,
  LEAD_TYPES,
  leadTypeForForm,
  validateLeadInput,
  withinDuplicateWindow,
  type LeadFormId,
} from "../lib/leads";
import { hashIp } from "../lib/ip-hash";
import { adminNotificationEmail, ipHashSalt, resendFromEmail } from "../lib/site";

const inputSchema = z.object({
  form: z.enum(["waitlist", "for-restaurants", "contact"]),
  name: z.string().max(200).optional(),
  email: z.string().max(320).optional(),
  phone: z.string().max(40).optional(),
  restaurant_name: z.string().max(200).optional(),
  area: z.string().max(120).optional(),
  cuisines: z.array(z.string().max(80)).max(12).optional(),
  message: z.string().max(2400).optional(),
  consent: z.boolean().optional(),
  source: z.string().max(60).optional(),
});

export interface LeadOutcome {
  ok: boolean;
  code?: string;
  message?: string;
}

function clientMeta(): { ip: string; userAgent: string } {
  try {
    const request = getRequest();
    return {
      ip:
        request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
        request.headers.get("x-real-ip") ??
        "unknown",
      userAgent: (request.headers.get("user-agent") ?? "").slice(0, 300),
    };
  } catch {
    return { ip: "unknown", userAgent: "" };
  }
}

function notificationHtml(input: {
  type: string;
  name: string;
  email: string;
  restaurantName?: string;
  area?: string;
  cuisines?: string[];
  message?: string;
}): string {
  const rows = [
    ["Type", input.type],
    ["Name", input.name],
    ["Email", input.email],
    ...(input.restaurantName ? [["Restaurant", input.restaurantName]] : []),
    ...(input.area ? [["Area", input.area]] : []),
    ...(input.cuisines && input.cuisines.length > 0 ? [["Cuisines", input.cuisines.join(", ")]] : []),
    ...(input.message ? [["Message", input.message]] : []),
  ] as Array<[string, string]>;
  return `<h2>New website lead</h2><table>${rows
    .map(
      ([k, v]) =>
        `<tr><td style="padding:4px 12px 4px 0;color:${BRAND.colors.pennBlue};"><strong>${k}</strong></td><td style="padding:4px 0;">${String(v).replace(/</g, "&lt;")}</td></tr>`,
    )
    .join("")}</table><p>Review in the NUMO staff console: Leads.</p>`;
}

export const createLeadFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => inputSchema.parse(input))
  .handler(async ({ data }): Promise<LeadOutcome> => {
    // Form -> lead type (pure mapping; keeps the wire payload tiny).
    const type = leadTypeForForm(data.form as LeadFormId);

    // The form component enforces consent client-side too; here it is the
    // hard server-side rule.
    const candidate = {
      type,
      name: data.name ?? "",
      email: data.email ?? "",
      phone: data.phone,
      restaurant_name: data.restaurant_name,
      area: data.area,
      cuisines: data.cuisines,
      message: data.message,
      consent: data.consent === true,
      source: data.source,
    };
    const validated = validateLeadInput(candidate);
    if (!validated.ok) {
      return { ok: false, code: "invalid", message: validated.errors[0] };
    }

    const { ip, userAgent } = clientMeta();
    const ipHash = hashIp(ip, ipHashSalt());

    // Abuse protection: max 5 leads per hour per ip_hash.
    const limit = consumeLeadAttempt(`lead:${ipHash}`);
    if (!limit.allowed) {
      return {
        ok: false,
        code: "rate_limited",
        message: `Too many submissions from this connection — try again in ${limit.retryAfterSeconds}s.`,
      };
    }

    const pb = await getSuperuserClient(getPocketbaseEnv());
    const record = buildLeadRecord(candidate);

    // Duplicate suppression: same email + type within 10 minutes -> friendly
    // success, no second row. PocketBase autodate filter format is
    // "YYYY-MM-DD HH:MM:SS.mmmZ" (space separator, millisecond precision).
    const dupeWindow = new Date(Date.now() - 10 * 60 * 1000)
      .toISOString()
      .replace("T", " ")
      .slice(0, 23);
    const dupes = await pb
      .collection("website_leads")
      .getList(1, 1, {
        filter: `type = "${type}" && email = "${record.email as string}" && created >= "${dupeWindow}Z"`,
        requestKey: null,
      })
      .catch(() => null);
    if (dupes && dupes.items.some((d) => withinDuplicateWindow(String(d.created ?? "")))) {
      return {
        ok: true,
        code: "duplicate",
        message: "We've already received this — thanks! Our team will be in touch soon.",
      };
    }

    const created = await pb.collection("website_leads").create({
      ...record,
      ip_hash: ipHash.slice(0, 80),
      user_agent: userAgent.slice(0, 300),
    });

    // Staff notification — best effort only.
    try {
      const to = adminNotificationEmail();
      const fromEmail = resendFromEmail();
      const result = await sendEmail(
        {
          apiKey: process.env.RESEND_API_KEY ?? "",
          fromEmail,
          fromName: "NUMO website",
        },
        {
          to,
          subject: `New website lead: ${type}${record.restaurant_name ? ` — ${record.restaurant_name}` : ""}`,
          html: notificationHtml({
            type,
            name: String(record.name),
            email: String(record.email),
            restaurantName: record.restaurant_name as string | undefined,
            area: record.area as string | undefined,
            cuisines: record.cuisines as string[] | undefined,
            message: record.message as string | undefined,
          }),
          text: `New website lead (${type}): ${record.name} <${record.email}>${record.restaurant_name ? ` — ${record.restaurant_name}` : ""}`,
        },
      );
      if (!result.ok) {
        console.log(`[website] lead ${created.id} stored; staff email skipped (${result.reason})`);
      }
    } catch (err) {
      console.log(`[website] lead ${created.id} stored; staff email failed: ${err instanceof Error ? err.message : err}`);
    }

    return { ok: true, message: "Thanks — our team will be in touch soon." };
  });

// Keep the vocabulary import referenced (select values documented in one place).
export const LEAD_TYPE_VALUES = LEAD_TYPES;
