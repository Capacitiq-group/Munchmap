/**
 * Global cart-drawer store (iteration-13 §33/§35). One drawer instance lives
 * in the root route; any page (header pill, restaurant listing, item modal)
 * opens it through this pub/sub so the badge and drawer stay in sync.
 */
type Listener = () => void;

let open = false;
let version = 0;
const listeners = new Set<Listener>();

export function isCartDrawerOpen(): boolean {
  return open;
}

export function openCartDrawer(): void {
  open = true;
  version += 1;
  listeners.forEach((l) => l());
}

export function closeCartDrawer(): void {
  open = false;
  version += 1;
  listeners.forEach((l) => l());
}

export function subscribeCartDrawer(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function cartDrawerVersion(): number {
  return version;
}

/** Area selector persistence (§33): the chosen area updates discovery. */
export const AREA_STORAGE_KEY = "numo-area";

export function loadArea(): string {
  try {
    return window.localStorage.getItem(AREA_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveArea(area: string): void {
  try {
    if (area.trim()) window.localStorage.setItem(AREA_STORAGE_KEY, area.trim());
    else window.localStorage.removeItem(AREA_STORAGE_KEY);
  } catch {
    /* private mode — area lives for the session only */
  }
}
