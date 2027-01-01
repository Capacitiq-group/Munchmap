/**
 * website_leads queue server functions — the marketing-site intake (waitlist,
 * restaurant applications, contact messages). The collection is rule-locked
 * (all rules null: leads are created ONLY via the website app's server
 * functions), so staff reads and status changes run here through the
 * superuser client AFTER requireStaff re-verifies the role.
 *
 * Projections are explicit: ip_hash (salted abuse metadata) is deliberately
 * NOT returned — staff triage never needs it and it must not leak into logs.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireStaff } from "./guard";
import { buildLeadFilter, LEAD_STATUSES, LEAD_TYPES, canTransition, type LeadStatus } from "../lib/leads";

const pbIdSchema = z.string().regex(/^[a-zA-Z0-9]+$/, "Invalid record id");

export interface LeadRow {
  id: string;
  type: string;
  name: string;
  email: string;
  phone: string;
  restaurantName: string;
  area: string;
  cuisines: string[];
  message: string;
  consent: boolean;
  source: string;
  status: string;
  createdAt: string;
  userAgent: string;
}

export interface LeadQueue {
  rows: LeadRow[];
  counts: { new: number; total: number };
}

const listSchema = z.object({
  token: z.string().min(1),
  type: z.enum(["all", ...LEAD_TYPES]).optional(),
  status: z.enum(["all", ...LEAD_STATUSES]).optional(),
  q: z.string().max(120).optional(),
});

export const websiteLeadsFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => listSchema.parse(input))
  .handler(async ({ data }): Promise<LeadQueue> => {
    const { pb } = await requireStaff(data.token);
    const filter = buildLeadFilter(data.type ?? "all", data.status ?? "all", data.q ?? "");
    const rows = await pb
      .collection("website_leads")
      .getFullList({
        ...(filter ? { filter } : {}),
        sort: "-created",
        requestKey: null,
      })
      .catch(() => []);
    const projected: LeadRow[] = rows.map((row) => ({
      id: String(row.id),
      type: String(row.type ?? ""),
      name: String(row.name ?? ""),
      email: String(row.email ?? ""),
      phone: String(row.phone ?? ""),
      restaurantName: String(row.restaurant_name ?? ""),
      area: String(row.area ?? ""),
      cuisines: Array.isArray(row.cuisines) ? row.cuisines.map(String) : [],
      message: String(row.message ?? ""),
      consent: row.consent === true,
      source: String(row.source ?? ""),
      status: String(row.status ?? "new"),
      createdAt: String(row.created ?? ""),
      userAgent: String(row.user_agent ?? ""),
    }));
    return {
      rows: projected,
      counts: {
        new: projected.filter((r) => r.status === "new").length,
        total: projected.length,
      },
    };
  });

const statusSchema = z.object({
  token: z.string().min(1),
  leadId: pbIdSchema,
  status: z.enum(LEAD_STATUSES),
});

export interface LeadActionResult {
  ok: boolean;
  code?: string;
  message?: string;
}

/**
 * Marks a lead contacted/closed (or back to new). The transition rule is
 * enforced here (not just in the UI) so a stale client cannot skip states.
 */
export const leadStatusFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => statusSchema.parse(input))
  .handler(async ({ data }): Promise<LeadActionResult> => {
    const { pb } = await requireStaff(data.token);
    const lead = await pb
      .collection("website_leads")
      .getOne(data.leadId, { requestKey: null })
      .catch(() => null);
    if (!lead) {
      return { ok: false, code: "not_found", message: "Lead not found — it may have been deleted." };
    }
    const from = String(lead.status ?? "new") as LeadStatus;
    if (!canTransition(from, data.status)) {
      return { ok: false, code: "invalid_transition", message: `A ${from} lead cannot move to ${data.status}.` };
    }
    await pb.collection("website_leads").update(data.leadId, { status: data.status });
    return { ok: true };
  });
