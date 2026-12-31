/** Cart-restored toast (iteration 6 §B8) — sessionStorage survives reloads. */
import { describe, expect, it } from "vitest";
import { cartRestoreNotice } from "../src/lib/cart";

describe("cartRestoreNotice", () => {
  it("is silent with an empty cart", () => {
    expect(cartRestoreNotice([])).toBeNull();
  });
  it("announces one restored item", () => {
    expect(cartRestoreNotice([{ menuItemId: "m1", name: "Bun", priceCents: 500, quantity: 1 }])).toBe(
      "Cart restored — your 1 saved item is ready to check out.",
    );
  });
  it("counts quantity, not lines", () => {
    expect(
      cartRestoreNotice([
        { menuItemId: "m1", name: "Bun", priceCents: 500, quantity: 2 },
        { menuItemId: "m2", name: "Pie", priceCents: 900, quantity: 1 },
      ]),
    ).toBe("Cart restored — your 3 saved items are ready to check out.");
  });
});
