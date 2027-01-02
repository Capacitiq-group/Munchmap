/**
 * Restaurant role/permission matrix (iteration-15 §1 — locked register).
 * Owner > Manager > Staff. The matrix is the SINGLE source for both the
 * portal navigation and SERVER-SIDE enforcement — hiding a control is never
 * sufficient authorisation (spec §1.1).
 */
export type RestaurantRole = "owner" | "manager" | "staff";

export type Capability =
  | "orders" // orders + KDS
  | "counter" // counter/waiter orders and till payments
  | "tables" // tables + QR sessions (view, open/close, print)
  | "tables_edit" // create/edit/delete tables
  | "orders_fallback" // manual delivered fallback + order cancel (owner/manager)
  | "busy" // toggle Busy Mode (operational control)
  | "menu" // menu management
  | "website" // website + profile
  | "promotions" // promotions
  | "meet" // Meet to Connect
  | "reviews" // reviews view (all roles)
  | "reviews_report" // report/hide a customer review
  | "earnings" // earnings + settlements
  | "analytics" // analytics
  | "subscription" // subscription + billing
  | "staff" // staff management
  | "settings" // restaurant settings
  | "support" // support
  | "founding"; // Founding 30

/** Locked register §1. Staff can toggle Busy Mode; no staff earnings;
 * managers cannot manage billing or staff. */
export const PERMISSION_MATRIX: Record<Capability, Record<RestaurantRole, "full" | "view" | "none">> = {
  orders: { owner: "full", manager: "full", staff: "full" },
  counter: { owner: "full", manager: "full", staff: "full" },
  tables: { owner: "full", manager: "full", staff: "full" },
  tables_edit: { owner: "full", manager: "full", staff: "none" },
  orders_fallback: { owner: "full", manager: "full", staff: "none" },
  busy: { owner: "full", manager: "full", staff: "full" },
  menu: { owner: "full", manager: "full", staff: "none" },
  website: { owner: "full", manager: "full", staff: "none" },
  promotions: { owner: "full", manager: "full", staff: "none" },
  meet: { owner: "full", manager: "full", staff: "none" },
  reviews: { owner: "full", manager: "full", staff: "view" },
  reviews_report: { owner: "full", manager: "full", staff: "none" },
  earnings: { owner: "full", manager: "view", staff: "none" },
  analytics: { owner: "full", manager: "full", staff: "none" },
  subscription: { owner: "full", manager: "none", staff: "none" },
  staff: { owner: "full", manager: "none", staff: "none" },
  settings: { owner: "full", manager: "full", staff: "none" },
  support: { owner: "full", manager: "full", staff: "full" },
  founding: { owner: "full", manager: "view", staff: "none" },
};

/** True when the role may PERFORM the capability (not just view it). */
export function can(role: RestaurantRole | string | undefined, capability: Capability): boolean {
  if (role !== "owner" && role !== "manager" && role !== "staff") return false;
  return PERMISSION_MATRIX[capability][role] === "full";
}

/** True when the role may SEE the area (full or view). */
export function canView(role: RestaurantRole | string | undefined, capability: Capability): boolean {
  if (role !== "owner" && role !== "manager" && role !== "staff") return false;
  return PERMISSION_MATRIX[capability][role] !== "none";
}

/** Thrown by server-side role guards. */
export class PermissionError extends Error {
  constructor(public readonly capability: Capability) {
    super(`role is not permitted to perform: ${capability}`);
  }
}
