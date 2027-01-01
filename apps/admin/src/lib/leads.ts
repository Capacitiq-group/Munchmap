/**
 * Leads queue helpers (pure): the website_leads vocabulary, PocketBase
 * filter composition for the type/status filters, display labels and the
 * status-transition rules for the "mark contacted/closed" actions.
 */

export const LEAD_TYPES = ["customer_waitlist", "restaurant_application", "contact"] as const;
export type LeadType = (typeof LEAD_TYPES)[number];

export const LEAD_STATUSES = ["new", "contacted", "closed"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const LEAD_TYPE_LABELS: Record<LeadType, string> = {
  customer_waitlist: "Customer waitlist",
  restaurant_application: "Restaurant application",
  contact: "Contact message",
};

export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  new: "New",
  contacted: "Contacted",
  closed: "Closed",
};

/** Statuses staff may move a lead onto from its current status. */
export const LEAD_STATUS_TRANSITIONS: Record<LeadStatus, LeadStatus[]> = {
  new: ["contacted", "closed"],
  contacted: ["closed", "new"],
  closed: ["new", "contacted"],
};

export function canTransition(from: LeadStatus, to: LeadStatus): boolean {
  return LEAD_STATUS_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Composes the PocketBase filter for the leads queue. "all" (the default)
 * disables that facet; email/name free-text filters are escaped so a stray
 * quote cannot break the filter.
 */
export function buildLeadFilter(
  type: LeadType | "all",
  status: LeadStatus | "all",
  query = "",
): string {
  const parts: string[] = [];
  if (type !== "all") parts.push(`type = "${type}"`);
  if (status !== "all") parts.push(`status = "${status}"`);
  const term = escapePbFilterLike(query.trim());
  if (term) {
    parts.push(`(name ~ "${term}" || email ~ "${term}" || restaurant_name ~ "${term}")`);
  }
  return parts.join(" && ");
}

/** Strips quotes/backslashes — PB filters are double-quoted strings. */
export function escapePbFilterLike(value: string): string {
  return value.replace(/["\\]/g, "");
}

/** True when the lead row should be highlighted as untouched work. */
export function isNewLead(status: string, createdAtIso: string, now: number = Date.now()): boolean {
  if (status !== "new") return false;
  const created = new Date(createdAtIso).getTime();
  return Number.isFinite(created) && now - created < 14 * 24 * 60 * 60 * 1000;
}
