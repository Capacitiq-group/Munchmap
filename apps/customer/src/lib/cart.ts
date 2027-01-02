/**
 * Multi-restaurant cart (iteration-12 §4). Items from ANY number of
 * restaurants coexist in localStorage; each restaurant's group is keyed
 * separately (`numo-cart:<restaurantId>`) so orders can never mix — checkout
 * always targets exactly one restaurant's group.
 *
 * DATA RULES:
 *  - Item prices shown in the cart come from menu_items.price_cents and are
 *    DISPLAY ONLY. The server re-resolves every price via services/api
 *    createOrder; the client submits only menuItemId + quantity.
 *  - The client NEVER computes fees. The only "fee-ish" value it shows is
 *    the restaurant's listed delivery price, and only when the fulfilment
 *    toggle is Delivery. Low-order/coordination fees are never computed
 *    here — checkout totals come back from the server.
 *  - One checkout at a time: checking out restaurant A leaves restaurant
 *    B's items untouched ("saved for later — checkout separately").
 */

export interface CartLine {
  menuItemId: string;
  name: string;
  priceCents: number;
  quantity: number;
  notes?: string;
}

export type Fulfillment = "delivery" | "collection";

/** Storage key prefix — one key per restaurant so carts never mix. */
export const CART_KEY_PREFIX = "numo-cart:";

export function makeCartKey(restaurantId: string): string {
  return `${CART_KEY_PREFIX}${restaurantId}`;
}

/** Extracts the restaurant id from a cart key (or null if not a cart key). */
export function restaurantIdFromKey(key: string): string | null {
  return key.startsWith(CART_KEY_PREFIX) ? key.slice(CART_KEY_PREFIX.length) : null;
}

/** All restaurant ids that currently hold items in the given storage. */
export function listCartRestaurantIds(storage: Storage): string[] {
  const ids: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key) continue;
    const id = restaurantIdFromKey(key);
    if (id) ids.push(id);
  }
  return ids.sort();
}

/** Every non-empty cart group, keyed by restaurant id. */
export function loadAllCarts(storage: Storage): Record<string, CartLine[]> {
  const out: Record<string, CartLine[]> = {};
  for (const id of listCartRestaurantIds(storage)) {
    const lines = loadCart(storage, id);
    if (lines.length > 0) out[id] = lines;
  }
  return out;
}

/** Total item count across ALL restaurant carts (header badge value). */
export function totalCartItemCount(storage: Storage): number {
  return Object.values(loadAllCarts(storage)).reduce((sum, lines) => sum + cartItemCount(lines), 0);
}

/** Removes every restaurant cart ("Clear all"). */
export function clearAllCarts(storage: Storage): void {
  for (const id of listCartRestaurantIds(storage)) {
    storage.removeItem(makeCartKey(id));
  }
}

function sanitizeLines(raw: unknown): CartLine[] {
  if (!Array.isArray(raw)) return [];
  const lines: CartLine[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const menuItemId = typeof rec.menuItemId === "string" ? rec.menuItemId : "";
    const name = typeof rec.name === "string" ? rec.name : "";
    const priceCents = Number(rec.priceCents);
    const quantity = Number(rec.quantity);
    if (!menuItemId || !Number.isInteger(priceCents) || priceCents < 0) continue;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) continue;
    lines.push({
      menuItemId,
      name,
      priceCents,
      quantity,
      ...(typeof rec.notes === "string" && rec.notes ? { notes: rec.notes } : {}),
    });
  }
  return lines;
}

/** Reads (and cleans) a cart from the given storage. Missing keys -> []. */
export function loadCart(storage: Storage, restaurantId: string): CartLine[] {
  const key = makeCartKey(restaurantId);
  const raw = storage.getItem(key);
  if (!raw) return [];
  try {
    return sanitizeLines(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveCart(storage: Storage, restaurantId: string, lines: CartLine[]): void {
  const key = makeCartKey(restaurantId);
  if (lines.length === 0) {
    storage.removeItem(key);
    return;
  }
  storage.setItem(key, JSON.stringify(sanitizeLines(lines)));
}

export function addOrIncrementLine(lines: CartLine[], line: Omit<CartLine, "quantity">, quantity = 1): CartLine[] {
  const existing = lines.find((l) => l.menuItemId === line.menuItemId);
  if (!existing) {
    return [...lines, { ...line, quantity: Math.max(1, Math.min(99, quantity)) }];
  }
  return lines.map((l) =>
    l.menuItemId === line.menuItemId ? { ...l, quantity: Math.min(99, l.quantity + quantity) } : l,
  );
}

export function setLineQuantity(lines: CartLine[], menuItemId: string, quantity: number): CartLine[] {
  if (quantity < 1) return lines.filter((l) => l.menuItemId !== menuItemId);
  return lines.map((l) => (l.menuItemId === menuItemId ? { ...l, quantity: Math.min(99, quantity) } : l));
}

export function removeLine(lines: CartLine[], menuItemId: string): CartLine[] {
  return lines.filter((l) => l.menuItemId !== menuItemId);
}

/**
 * Display-only food subtotal (sum of item prices). The authoritative
 * subtotal is recomputed server-side at checkout.
 */
export function foodSubtotalCents(lines: CartLine[]): number {
  return lines.reduce((sum, l) => sum + l.priceCents * l.quantity, 0);
}

export function cartItemCount(lines: CartLine[]): number {
  return lines.reduce((sum, l) => sum + l.quantity, 0);
}

/**
 * "Cart restored" notice (iteration 6 §B8): the cart already survives
 * reloads via sessionStorage keyed per restaurant; on mount the page toasts
 * this line when it restored a non-empty cart. Null when there is nothing
 * to announce (no lines, or a single line that has not changed).
 */
export function cartRestoreNotice(lines: CartLine[]): string | null {
  const count = cartItemCount(lines);
  if (count <= 0) return null;
  return count === 1
    ? "Cart restored — your 1 saved item is ready to check out."
    : `Cart restored — your ${count} saved items are ready to check out.`;
}

/**
 * Delivery-fee gating helper — the ONLY fee-adjacent value the client
 * shows. Collection costs nothing; delivery shows the restaurant's own
 * listed delivery price. Everything else (low-order fee below R70,
 * coordination fees) is computed server-side and appears only after
 * checkout.
 */
export function deliveryFeeCents(fulfillment: Fulfillment, restaurantDeliveryPriceCents: number): number {
  if (fulfillment !== "delivery") return 0;
  const price = Number(restaurantDeliveryPriceCents);
  if (!Number.isFinite(price) || price < 0) return 0;
  return Math.floor(price);
}

/** Neutral fee note shown pre-checkout (never a computed value). */
export const FEE_NOTE =
  "Low-order fee (R6 below R70) and coordination fees apply at checkout — computed server-side.";

/** Delivery requires these address fields before checkout is possible. */
export interface DeliveryDetails {
  contactName: string;
  contactPhone: string;
  addressLine1: string;
  city: string;
}

export function isDeliveryDetailsComplete(details: DeliveryDetails): boolean {
  return Boolean(
    details.contactName.trim() &&
      details.contactPhone.trim() &&
      details.addressLine1.trim() &&
      details.city.trim(),
  );
}
