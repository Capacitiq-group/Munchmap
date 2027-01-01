/**
 * Maps raw PocketBase restaurant records (with expanded location +
 * cuisine names) to @numo/types PublicRestaurantDto. Mirrors the
 * server-side toPublicRestaurant projection; only public fields survive.
 */
import type { PublicRestaurantDto } from "@numo/types";
import { pocketbaseBrowserUrl } from "./pocketbase";

/**
 * Resolves a PocketBase file field (which stores just the filename) to an
 * absolute, browser-reachable URL against the PUBLIC PocketBase origin.
 * Records that already store an absolute URL pass through unchanged.
 */
export function absoluteFileUrl(collection: string, recordId: string, filename: string): string {
  if (!filename) return "";
  if (/^https?:\/\//i.test(filename)) return filename;
  const base = pocketbaseBrowserUrl().replace(/\/$/, "");
  return `${base}/api/files/${collection}/${recordId}/${filename}`;
}

export interface RawRestaurantRecord {
  id: string;
  name?: unknown;
  slug?: unknown;
  description?: unknown;
  status?: unknown;
  logo?: unknown;
  cover_image?: unknown;
  delivery_mode?: unknown;
  delivery_enabled?: unknown;
  collection_enabled?: unknown;
  busy_mode?: unknown;
  busy_mode_set_at?: unknown;
  delivery_price_cents?: unknown;
  estimated_preparation_minutes?: unknown;
  dine_in_enabled?: unknown;
  pay_at_till_enabled?: unknown;
  cash_at_till_enabled?: unknown;
  average_rating?: unknown;
  review_count?: unknown;
  is_busy?: unknown;
  busy_until?: unknown;
  expand?: {
    location?: { city?: unknown } | null;
  };
}

export function mapPublicRestaurant(
  record: RawRestaurantRecord,
  opts: { cuisineNames?: string[]; now?: number } = {},
): PublicRestaurantDto {
  const now = opts.now ?? Date.now();
  const busyUntil = record.busy_until ? new Date(String(record.busy_until)).getTime() : NaN;
  const isOpen =
    record.status === "active" && (!record.is_busy || (Number.isFinite(busyUntil) && busyUntil <= now));
  return {
    id: String(record.id),
    name: String(record.name ?? ""),
    slug: String(record.slug ?? ""),
    description: String(record.description ?? ""),
    // Restaurants store their city on the related location record.
    city: String(record.expand?.location?.city ?? ""),
    cuisines: opts.cuisineNames ?? [],
    logoUrl: record.logo
      ? absoluteFileUrl("restaurants", String(record.id), String(record.logo))
      : undefined,
    coverImageUrl: record.cover_image
      ? absoluteFileUrl("restaurants", String(record.id), String(record.cover_image))
      : undefined,
    averageRating: Number(record.average_rating ?? 0),
    reviewCount: Number(record.review_count ?? 0),
    isOpen,
    deliveryEnabled: Boolean(record.delivery_enabled),
    collectionEnabled: Boolean(record.collection_enabled),
    busyMode: Boolean(record.busy_mode),
    busyModeSetAt: record.busy_mode_set_at ? String(record.busy_mode_set_at) : undefined,
    deliveryMode: String(record.delivery_mode ?? "collection") as PublicRestaurantDto["deliveryMode"],
    deliveryPriceCents: Number(record.delivery_price_cents ?? 0),
    estimatedPreparationMinutes: Number(record.estimated_preparation_minutes ?? 0),
    dineInEnabled: Boolean(record.dine_in_enabled),
    payAtTillEnabled: Boolean(record.pay_at_till_enabled),
    cashAtTillEnabled: Boolean(record.cash_at_till_enabled),
  };
}
