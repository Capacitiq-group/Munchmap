import { describe, expect, it } from "vitest";
import {
  addOrIncrementLine,
  cartItemCount,
  deliveryFeeCents,
  foodSubtotalCents,
  FEE_NOTE,
  isDeliveryDetailsComplete,
  loadCart,
  makeCartKey,
  removeLine,
  saveCart,
  setLineQuantity,
  type CartLine,
} from "../src/lib/cart";

/** Storage-shaped fake backed by a Map (vitest runs in node). */
function fakeSessionStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    key: () => null,
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  } as unknown as Storage;
}

const line = (menuItemId: string, priceCents: number, quantity = 1): CartLine => ({
  menuItemId,
  name: `Item ${menuItemId}`,
  priceCents,
  quantity,
});

describe("cart sessionStorage round-trip", () => {
  it("keys carts per restaurant", () => {
    expect(makeCartKey("abc123")).toBe("munchmap-cart:abc123");
  });

  it("round-trips lines through storage", () => {
    const storage = fakeSessionStorage();
    expect(loadCart(storage, "r1")).toEqual([]);
    const lines = [line("m1", 1250, 2), line("m2", 690)];
    saveCart(storage, "r1", lines);
    expect(loadCart(storage, "r1")).toEqual(lines);
  });

  it("keeps separate carts per restaurant key", () => {
    const storage = fakeSessionStorage();
    saveCart(storage, "r1", [line("m1", 100)]);
    saveCart(storage, "r2", [line("m9", 500, 3)]);
    expect(loadCart(storage, "r1")).toHaveLength(1);
    expect(loadCart(storage, "r2")[0]?.quantity).toBe(3);
  });

  it("drops corrupt payloads instead of throwing", () => {
    const storage = fakeSessionStorage();
    storage.setItem(makeCartKey("r1"), "not json at all");
    expect(loadCart(storage, "r1")).toEqual([]);
  });

  it("sanitizes junk records and bad quantities on load", () => {
    const storage = fakeSessionStorage();
    storage.setItem(
      makeCartKey("r1"),
      JSON.stringify([
        { menuItemId: "ok", name: "A", priceCents: 1000, quantity: 2 },
        { menuItemId: "", name: "no id", priceCents: 500, quantity: 1 },
        { menuItemId: "neg", name: "B", priceCents: 100, quantity: -3 },
        { menuItemId: "float", name: "C", priceCents: 12.5, quantity: 1 },
        "garbage",
      ]),
    );
    const loaded = loadCart(storage, "r1");
    expect(loaded).toEqual([{ menuItemId: "ok", name: "A", priceCents: 1000, quantity: 2 }]);
  });

  it("clears the key when saving an empty cart", () => {
    const storage = fakeSessionStorage();
    saveCart(storage, "r1", [line("m1", 100)]);
    saveCart(storage, "r1", []);
    expect(storage.getItem(makeCartKey("r1"))).toBeNull();
  });

  it("addOrIncrementLine merges duplicate items and caps quantity", () => {
    let lines = addOrIncrementLine([], { menuItemId: "m1", name: "A", priceCents: 100 });
    lines = addOrIncrementLine(lines, { menuItemId: "m1", name: "A", priceCents: 100 }, 98);
    lines = addOrIncrementLine(lines, { menuItemId: "m1", name: "A", priceCents: 100 }, 5);
    expect(lines[0]?.quantity).toBe(99);
  });

  it("setLineQuantity below 1 removes the line", () => {
    const lines = [line("m1", 100), line("m2", 200)];
    const next = setLineQuantity(lines, "m1", 0);
    expect(next.map((l) => l.menuItemId)).toEqual(["m2"]);
    expect(removeLine(lines, "m2").map((l) => l.menuItemId)).toEqual(["m1"]);
  });
});

describe("server-side fee boundaries in the cart", () => {
  it("gates the delivery fee on the fulfillment toggle only", () => {
    expect(deliveryFeeCents("delivery", 2500)).toBe(2500);
    expect(deliveryFeeCents("collection", 2500)).toBe(0);
    expect(deliveryFeeCents("delivery", 0)).toBe(0);
  });

  it("never invents a delivery fee from junk input", () => {
    expect(deliveryFeeCents("delivery", Number.NaN)).toBe(0);
    expect(deliveryFeeCents("delivery", -500)).toBe(0);
    expect(deliveryFeeCents("delivery", 1999.9)).toBe(1999);
  });

  it("totals only item prices (display), never fees", () => {
    const lines = [line("m1", 1250, 2), line("m2", 690, 1)];
    expect(foodSubtotalCents(lines)).toBe(3190);
    expect(cartItemCount(lines)).toBe(3);
  });

  it("keeps the neutral fee note (no client-side fee math)", () => {
    expect(FEE_NOTE).toContain("computed server-side");
    expect(FEE_NOTE).toContain("Low-order fee");
  });

  it("requires the four delivery address fields", () => {
    expect(
      isDeliveryDetailsComplete({ contactName: "A", contactPhone: "0", addressLine1: "1 Street", city: "CT" }),
    ).toBe(true);
    expect(
      isDeliveryDetailsComplete({ contactName: "A", contactPhone: "0", addressLine1: "1 Street", city: " " }),
    ).toBe(false);
    expect(
      isDeliveryDetailsComplete({ contactName: "", contactPhone: "0", addressLine1: "1 Street", city: "CT" }),
    ).toBe(false);
  });
});
