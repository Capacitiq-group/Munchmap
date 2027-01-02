/**
 * Client-side mirror of the locked permission matrix (iteration-15 §1).
 * Used for NAVIGATION VISIBILITY only — every protected server function
 * re-checks the role server-side (spec §1.1: hiding a control is not
 * sufficient authorisation).
 */
export type PortalRole = "owner" | "manager" | "staff";

export const CAN: Record<PortalRole, string[]> = {
  owner: ["orders", "kds", "counter", "tables", "busy", "menu", "website", "promotions", "meet", "reviews", "earnings", "analytics", "subscription", "staff", "settings", "support", "founding"],
  manager: ["orders", "kds", "counter", "tables", "busy", "menu", "website", "promotions", "meet", "reviews", "analytics", "settings", "support", "founding", "earnings"],
  staff: ["orders", "kds", "counter", "tables", "busy", "support", "reviews"],
};

/** View-level visibility for the sidebar (view-only areas shown read-only). */
export function canView(role: PortalRole, area: string): boolean {
  return CAN[role]?.includes(area) ?? false;
}

/** Full-perform permission (used to disable edit controls). */
export function canPerform(role: PortalRole, area: string): boolean {
  const view = canView(role, area);
  if (!view) return false;
  // view-only areas for managers/staff: earnings (manager), reviews (staff), founding (manager)
  const viewOnly: Record<PortalRole, string[]> = { owner: [], manager: ["founding"], staff: ["reviews"] };
  return !viewOnly[role]?.includes(area);
}
