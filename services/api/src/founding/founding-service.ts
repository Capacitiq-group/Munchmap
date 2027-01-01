/**
 * Founding 30 Business Programme (iteration-10 §6).
 * Free period starts when the storefront goes LIVE (admin-verified), never at
 * application. No auto-charge at day 30 — explicit activation required.
 */

import { PB_COLLECTIONS } from "@numo/types";
import type PocketBase from "pocketbase";

export class FoundingError extends Error {
  constructor(
    public readonly code: "programme_full" | "not_approved" | "gate_unmet" | "no_subscription" | "already_converted",
    message?: string,
  ) {
    super(message ?? code);
  }
}

export interface FoundingGate {
  profilePublishedMandatory: boolean;
  menuCategoriesWithPricedItems: number;
  operatingHoursSet: boolean;
  serviceTogglesSet: boolean;
  testOrderCompleted: boolean;
}

export function evaluateFoundingGate(gate: FoundingGate): { ready: boolean; missing: string[] } {
  const missing: string[] = [];
  if (!gate.profilePublishedMandatory) missing.push("profile_published");
  if (gate.menuCategoriesWithPricedItems < 1) missing.push("menu_priced");
  if (!gate.operatingHoursSet) missing.push("operating_hours");
  if (!gate.serviceTogglesSet) missing.push("service_toggles");
  if (!gate.testOrderCompleted) missing.push("test_order");
  return { ready: missing.length === 0, missing };
}

async function nextFreeSlot(pb: PocketBase, maxSlots: number): Promise<number> {
  const taken = await pb.collection(PB_COLLECTIONS.restaurants).getList(1, 1, {
    filter: "founding_slot_number != \"\" && founding_slot_number != null",
    sort: "-founding_slot_number",
    requestKey: null,
  });
  const highest = taken.items.length > 0 ? Number(taken.items[0]!.founding_slot_number ?? 0) : 0;
  const next = highest + 1;
  if (next > maxSlots) throw new FoundingError("programme_full", "all 30 founding slots are taken");
  return next;
}

/** Approve a lead: pending restaurant record + founding_status=approved. */
export async function approveFoundingApplication(
  pb: PocketBase,
  lead: { restaurantName: string; ownerName: string; email: string; area?: string; cuisines?: string[] },
  actorUserId: string,
): Promise<{ restaurantId: string; slotNumber: number }> {
  const programme = await pb.collection(PB_COLLECTIONS.foundingProgramme).getList(1, 1, { requestKey: null });
  const maxSlots = programme.items[0] ? Number(programme.items[0].max_slots) : 30;
  const slot = await nextFreeSlot(pb, maxSlots);
  const nowIso = new Date().toISOString();
  // Restaurants require org/brand/location — create a placeholder hierarchy
  // from the lead (finalised during onboarding).
  const org = await pb.collection(PB_COLLECTIONS.organisations).create({
    name: `${lead.restaurantName} Org`, registration_type: "registered_business", status: "active",
  });
  const brand = await pb.collection(PB_COLLECTIONS.brands).create({
    organisation: org.id, name: `${lead.restaurantName} Brand`,
    slug: `fnd-${slot}-${Date.now().toString(36)}`,
  });
  const location = await pb.collection(PB_COLLECTIONS.locations).create({
    brand: brand.id, organisation: org.id,
    name: `${lead.restaurantName} — ${lead.area ?? "TBD"}`,
    slug: `fnd-${slot}-${Date.now().toString(36)}`,
    city: lead.area ?? "TBD", country: "ZA",
  });
  const restaurant = await pb.collection(PB_COLLECTIONS.restaurants).create({
    location: location.id,
    organisation: org.id,
    name: lead.restaurantName,
    slug: `fnd-${slot}-${Date.now().toString(36)}`,
    status: "draft",
    delivery_enabled: false,
    collection_enabled: true,
    delivery_mode: "",
    is_founding: false, // set true at Mark Founding Live
    founding_status: "approved",
    founding_slot_number: slot,
    founding_applied_at: nowIso,
    founding_approved_at: nowIso,
  });
  await pb.collection(PB_COLLECTIONS.foundingProgrammeEvents).create({
    restaurant: restaurant.id,
    event_type: "phase_1_completed",
    note: `approved from website lead (slot ${slot})`,
    actor: actorUserId,
  });
  return { restaurantId: restaurant.id, slotNumber: slot };
}

/**
 * Mark Founding Live — the storefront-readiness gate. Starts the 30-day clock.
 */
export async function markFoundingLive(pb: PocketBase, restaurantId: string, gate: FoundingGate): Promise<{ liveAt: string; endsAt: string; slotNumber: number }> {
  const readiness = evaluateFoundingGate(gate);
  if (!readiness.ready) {
    throw new FoundingError("gate_unmet", `missing: ${readiness.missing.join(", ")}`);
  }
  const restaurant = await pb.collection(PB_COLLECTIONS.restaurants).getOne(restaurantId, { requestKey: null });
  if (String(restaurant.founding_status) !== "approved" && String(restaurant.founding_status) !== "onboarding") {
    throw new FoundingError("not_approved");
  }
  const programme = await pb.collection(PB_COLLECTIONS.foundingProgramme).getList(1, 1, { requestKey: null });
  const maxSlots = programme.items[0] ? Number(programme.items[0].max_slots) : 30;
  const freeDays = programme.items[0] ? Number(programme.items[0].free_period_days) : 30;
  let slot = Number(restaurant.founding_slot_number ?? 0);
  if (!slot) slot = await nextFreeSlot(pb, maxSlots);
  const now = Date.now();
  const liveAt = new Date(now).toISOString();
  const endsAt = new Date(now + freeDays * 24 * 60 * 60 * 1000).toISOString();
  await pb.collection(PB_COLLECTIONS.restaurants).update(restaurantId, {
    founding_status: "live",
    founding_live_at: liveAt,
    founding_ends_at: endsAt,
    founding_slot_number: slot,
    founding_phase: 1,
    founding_phase_updated_at: liveAt,
    is_founding: true,
    founding_cohort_at: liveAt,
  });
  await pb.collection(PB_COLLECTIONS.foundingProgrammeEvents).create({
    restaurant: restaurantId,
    event_type: "phase_1_completed",
    note: `live; 30-day clock started, ends ${endsAt}`,
  });
  return { liveAt, endsAt, slotNumber: slot };
}

/** Marks a phase complete (1–4) and advances founding_phase. */
export async function markPhaseComplete(pb: PocketBase, restaurantId: string, phase: 1 | 2 | 3 | 4, note: string): Promise<void> {
  const eventMap = { 1: "phase_1_completed", 2: "phase_2_completed", 3: "phase_3_completed", 4: "phase_4_completed" } as const;
  await pb.collection(PB_COLLECTIONS.foundingProgrammeEvents).create({
    restaurant: restaurantId,
    event_type: eventMap[phase],
    note: note.slice(0, 300),
  });
  await pb.collection(PB_COLLECTIONS.restaurants).update(restaurantId, {
    founding_phase: phase,
    founding_phase_updated_at: new Date().toISOString(),
  });
}

/**
 * Day-30 conversion: explicit activation (card vaulting charge or hosted
 * checkout — NO auto-charge). Sets converted + 12-month price lock.
 */
export async function convertFoundingToPaid(
  pb: PocketBase,
  restaurantId: string,
): Promise<{ converted: true; priceLockedUntil: string }> {
  const restaurant = await pb.collection(PB_COLLECTIONS.restaurants).getOne(restaurantId, { requestKey: null });
  if (restaurant.founding_converted_to_paid === true) {
    throw new FoundingError("already_converted");
  }
  const now = Date.now();
  const priceLockedUntil = new Date(now + 12 * 30 * 24 * 60 * 60 * 1000).toISOString();
  await pb.collection(PB_COLLECTIONS.restaurants).update(restaurantId, {
    founding_converted_to_paid: true,
    founding_status: "graduated",
    founding_graduated_at: new Date(now).toISOString(),
    founding_price_locked_until: priceLockedUntil,
  });
  await pb.collection(PB_COLLECTIONS.foundingProgrammeEvents).create({
    restaurant: restaurantId,
    event_type: "converted_to_paid",
    note: "explicit activation by restaurant",
  });
  return { converted: true, priceLockedUntil };
}

/** Grace expiry: churned (orders paused, storefront read-only). */
export async function markChurned(pb: PocketBase, restaurantId: string, reason: string): Promise<void> {
  await pb.collection(PB_COLLECTIONS.restaurants).update(restaurantId, { founding_status: "churned" });
  await pb.collection(PB_COLLECTIONS.foundingProgrammeEvents).create({
    restaurant: restaurantId,
    event_type: "churned",
    note: reason.slice(0, 300),
  });
}
/** Canva toolkit seeds (iteration-10 §6.7) — links only, owner fills URLs. */
export const CANVA_TOOLKIT_SEED = [
  { title: "We're on NUMO", category: "announcement" },
  { title: "Find us on NUMO", category: "ordering" },
  { title: "How to order", category: "ordering" },
  { title: "Product spotlight", category: "product" },
  { title: "Today's special", category: "product" },
  { title: "New on the menu", category: "product" },
  { title: "Meet the business", category: "event" },
  { title: "Behind the scenes", category: "event" },
  { title: "Customer appreciation", category: "appreciation" },
  { title: "Weekend promotion", category: "event" },
] as const;

export async function seedCanvaToolkit(pb: PocketBase, restaurantId: string): Promise<number> {
  let n = 0;
  for (const t of CANVA_TOOLKIT_SEED) {
    const existing = await pb.collection(PB_COLLECTIONS.templateLinks).getList(1, 1, {
      filter: `title = "${t.title}" && category = "${t.category}"`,
      requestKey: null,
    });
    if (existing.items.length === 0) {
      await pb.collection(PB_COLLECTIONS.templateLinks).create({
        title: t.title,
        category: t.category,
        url: "https://www.canva.com/TBD-owner-to-fill",
      });
      n += 1;
    }
  }
  return n;
}
