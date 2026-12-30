import { useCallback, useEffect, useMemo, useState } from "react";
import { Card, FeeLine, Field, Input, Money, formatZar } from "@munchmap/ui";
import type { PublicMenuItemDto, PublicRestaurantDto } from "@munchmap/types";
import { createOrderFn, type CreateOrderOutcome } from "../server/create-order";
import {
  addOrIncrementLine,
  cartItemCount,
  deliveryFeeCents,
  foodSubtotalCents,
  FEE_NOTE,
  isDeliveryDetailsComplete,
  loadCart,
  removeLine,
  saveCart,
  setLineQuantity,
  type CartLine,
  type DeliveryDetails,
  type Fulfillment,
} from "../lib/cart";
import { currentCustomerToken } from "../lib/auth";

export interface RestaurantLoaderData {
  restaurant: PublicRestaurantDto;
  categories: Array<{ id: string; name: string }>;
  items: PublicMenuItemDto[];
}

interface MenuCategoryGroup {
  id: string;
  name: string;
  items: PublicMenuItemDto[];
}

export function RestaurantPage({ data }: { data: RestaurantLoaderData }) {
  const { restaurant } = data;
  const [lines, setLines] = useState<CartLine[]>([]);
  const [cartLoaded, setCartLoaded] = useState(false);
  const [fulfillment, setFulfillment] = useState<Fulfillment>(
    restaurant.deliveryMode === "collection" ? "collection" : "delivery",
  );
  const [delivery, setDelivery] = useState<DeliveryDetails>({
    contactName: "",
    contactPhone: "",
    addressLine1: "",
    city: restaurant.city || "",
  });
  const [discountCode, setDiscountCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<CreateOrderOutcome | null>(null);

  // Cart state lives in this component and mirrors sessionStorage keyed per
  // restaurant (ported from the source pattern — no global store).
  useEffect(() => {
    setLines(loadCart(window.sessionStorage, restaurant.id));
    setCartLoaded(true);
  }, [restaurant.id]);

  const updateLines = useCallback(
    (next: CartLine[]) => {
      setLines(next);
      if (cartLoaded) saveCart(window.sessionStorage, restaurant.id, next);
    },
    [cartLoaded, restaurant.id],
  );

  const groups: MenuCategoryGroup[] = useMemo(() => {
    return data.categories
      .map((category) => ({
        id: category.id,
        name: category.name,
        items: data.items.filter((i) => i.categoryId === category.id),
      }))
      .filter((g) => g.items.length > 0);
  }, [data.categories, data.items]);

  const subtotal = foodSubtotalCents(lines);
  const deliveryFee = deliveryFeeCents(fulfillment, restaurant.deliveryPriceCents);
  const deliveryReady = fulfillment === "collection" || isDeliveryDetailsComplete(delivery);
  const canCheckout = lines.length > 0 && deliveryReady && !submitting;

  async function checkout() {
    setSubmitting(true);
    setResult(null);
    try {
      const outcome = await createOrderFn({
        data: {
          restaurantId: restaurant.id,
          fulfillment,
          items: lines.map((l) => ({
            menuItemId: l.menuItemId,
            quantity: l.quantity,
            ...(l.notes ? { notes: l.notes } : {}),
          })),
          ...(fulfillment === "delivery"
            ? {
                delivery: {
                  contactName: delivery.contactName.trim(),
                  contactPhone: delivery.contactPhone.trim(),
                  addressLine1: delivery.addressLine1.trim(),
                  city: delivery.city.trim(),
                },
              }
            : {}),
          ...(discountCode.trim() ? { discountCode: discountCode.trim() } : {}),
          ...(currentCustomerToken() ? { token: currentCustomerToken()! } : {}),
        },
      });
      setResult(outcome);
      if (outcome.ok) {
        updateLines([]);
        setDiscountCode("");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-stone-800">{restaurant.name}</h1>
          <p className="mt-1 text-sm text-stone-500">
            {restaurant.cuisines.length > 0 ? restaurant.cuisines.join(" · ") : "Restaurant"}
            {restaurant.description ? ` — ${restaurant.description}` : ""}
          </p>
        </div>
        <div className="text-right text-sm text-stone-700">
          <div className="font-medium text-amber-600">★ {restaurant.averageRating.toFixed(1)}</div>
          <div>
            Delivery <Money cents={restaurant.deliveryPriceCents} />
          </div>
          <div>{restaurant.estimatedPreparationMinutes} min prep</div>
        </div>
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_360px]">
        <section className="flex flex-col gap-6">
          {groups.map((group) => (
            <div key={group.id}>
              <h2 className="mb-3 text-lg font-semibold text-stone-800">{group.name}</h2>
              <div className="flex flex-col gap-2">
                {group.items.map((item) => (
                  <Card key={item.id} className="flex items-center justify-between gap-4 py-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-stone-800">{item.name}</span>
                        {item.isFeatured ? (
                          <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand">
                            Featured
                          </span>
                        ) : null}
                      </div>
                      {item.description ? (
                        <p className="mt-0.5 text-sm text-stone-500">{item.description}</p>
                      ) : null}
                      {item.dietaryTags.length > 0 ? (
                        <p className="mt-1 text-xs text-stone-400">{item.dietaryTags.join(", ")}</p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <Money cents={item.priceCents} className="text-stone-800" />
                      <button
                        type="button"
                        onClick={() => updateLines(addOrIncrementLine(lines, {
                          menuItemId: item.id,
                          name: item.name,
                          priceCents: item.priceCents,
                        }))}
                        className="rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-dark"
                      >
                        Add
                      </button>
                    </div>
                  </Card>
                ))}
              </div>
            </div>
          ))}
          {groups.length === 0 ? (
            <Card>
              <p className="text-sm text-stone-500">The menu is not published yet.</p>
            </Card>
          ) : null}
        </section>

        <aside className="flex flex-col gap-4">
          <Card>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-stone-800">Your cart</h2>
              <span className="text-sm text-stone-500">{cartItemCount(lines)} items</span>
            </div>
            {lines.length === 0 ? (
              <p className="mt-3 text-sm text-stone-500">Add items from the menu to start an order.</p>
            ) : (
              <div className="mt-3 flex flex-col gap-2">
                {lines.map((line) => (
                  <div key={line.menuItemId} className="flex items-center justify-between gap-2 text-sm">
                    <div className="min-w-0">
                      <div className="truncate font-medium text-stone-700">{line.name}</div>
                      <div className="text-xs text-stone-400">
                        <Money cents={line.priceCents} /> each
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Decrease ${line.name}`}
                        onClick={() => updateLines(setLineQuantity(lines, line.menuItemId, line.quantity - 1))}
                        className="rounded border border-stone-300 px-2 py-0.5 hover:bg-stone-50"
                      >
                        −
                      </button>
                      <span className="w-6 text-center">{line.quantity}</span>
                      <button
                        type="button"
                        aria-label={`Increase ${line.name}`}
                        onClick={() => updateLines(setLineQuantity(lines, line.menuItemId, line.quantity + 1))}
                        className="rounded border border-stone-300 px-2 py-0.5 hover:bg-stone-50"
                      >
                        +
                      </button>
                      <Money cents={line.priceCents * line.quantity} className="w-20 text-right" />
                      <button
                        type="button"
                        aria-label={`Remove ${line.name}`}
                        onClick={() => updateLines(removeLine(lines, line.menuItemId))}
                        className="ml-1 text-stone-400 hover:text-red-600"
                      >
                        ×
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-4 border-t border-stone-200 pt-3">
              {/* Display-only subtotal of menu prices; fees are never computed here. */}
              <FeeLine label="Food subtotal (display only)" cents={subtotal} muted />
              <FeeLine
                label={fulfillment === "delivery" ? "Delivery fee (restaurant's listed price)" : "Delivery fee"}
                cents={deliveryFee}
                muted={fulfillment !== "delivery"}
              />
              <p className="mt-2 text-xs text-stone-500">{FEE_NOTE}</p>
            </div>

            <div className="mt-4">
              <div className="flex rounded-lg border border-stone-300 p-1 text-sm">
                {(["delivery", "collection"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setFulfillment(mode)}
                    className={`flex-1 rounded-md px-3 py-1.5 capitalize transition ${
                      fulfillment === mode ? "bg-brand text-white" : "text-stone-600 hover:bg-stone-100"
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            {fulfillment === "delivery" ? (
              <div className="mt-4 flex flex-col gap-3">
                <Field label="Contact name">
                  <Input
                    value={delivery.contactName}
                    onChange={(e) => setDelivery({ ...delivery, contactName: e.target.value })}
                  />
                </Field>
                <Field label="Contact phone">
                  <Input
                    value={delivery.contactPhone}
                    onChange={(e) => setDelivery({ ...delivery, contactPhone: e.target.value })}
                  />
                </Field>
                <Field label="Address line 1">
                  <Input
                    value={delivery.addressLine1}
                    onChange={(e) => setDelivery({ ...delivery, addressLine1: e.target.value })}
                  />
                </Field>
                <Field label="City">
                  <Input value={delivery.city} onChange={(e) => setDelivery({ ...delivery, city: e.target.value })} />
                </Field>
              </div>
            ) : null}

            <div className="mt-4">
              <Field label="Discount code (optional)">
                <Input
                  value={discountCode}
                  onChange={(e) => setDiscountCode(e.target.value)}
                  placeholder="One discount per order"
                />
              </Field>
            </div>

            <button
              type="button"
              onClick={checkout}
              disabled={!canCheckout}
              className="mt-4 w-full rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-50"
            >
              {submitting ? "Placing order…" : "Checkout"}
            </button>
            {!deliveryReady ? (
              <p className="mt-2 text-xs text-red-600">Complete the delivery address to check out.</p>
            ) : null}
            <p className="mt-2 text-xs text-stone-400">
              Items are priced server-side at checkout; you only submit item ids and quantities.
            </p>
          </Card>

          {result ? <CheckoutResult result={result} /> : null}
        </aside>
      </div>
    </main>
  );
}

function CheckoutResult({ result }: { result: CreateOrderOutcome }) {
  if (!result.ok) {
    return (
      <Card className="border-red-200">
        <h3 className="font-semibold text-red-700">Order could not be placed</h3>
        <p className="mt-1 text-sm text-stone-600">{result.message ?? result.code}</p>
        {result.fieldErrors ? (
          <ul className="mt-2 list-disc pl-5 text-xs text-red-600">
            {Object.entries(result.fieldErrors).map(([field, message]) => (
              <li key={field}>
                {field}: {message}
              </li>
            ))}
          </ul>
        ) : null}
      </Card>
    );
  }

  return (
    <Card className="border-green-200">
      {result.mockPayment ? (
        <>
          <h3 className="font-semibold text-green-700">Mock payment: order created</h3>
          <p className="mt-1 text-sm text-stone-600">
            Paystack is in mock mode — no live charge was made. Your order reference:
          </p>
          <p className="mt-1 font-mono text-lg font-bold text-brand">{result.orderReference}</p>
          {result.collectionReference ? (
            <p className="mt-2 text-sm text-stone-600">
              Show this collection reference at the counter:{" "}
              <span className="font-mono font-semibold">{result.collectionReference}</span>
            </p>
          ) : null}
        </>
      ) : (
        <>
          <h3 className="font-semibold text-stone-800">Order created — payment required</h3>
          <p className="mt-1 text-sm text-stone-600">
            Order reference <span className="font-mono font-semibold">{result.orderReference}</span>.
          </p>
          <p className="mt-2 text-xs text-stone-500">{result.payRedirectNote}</p>
        </>
      )}

      <div className="mt-4 border-t border-stone-200 pt-3">
        <h4 className="mb-1 text-sm font-semibold text-stone-700">Server-computed totals</h4>
        {result.totals ? (
          <>
            <FeeLine label="Food subtotal" cents={result.totals.foodSubtotalPreDiscountCents} />
            {result.totals.discountTotalCents > 0 ? (
              <FeeLine label="Discount" cents={-result.totals.discountTotalCents} />
            ) : null}
            <FeeLine label="Delivery" cents={result.totals.deliveryCents} />
            <FeeLine label="Low-order fee" cents={result.totals.lowOrderFeeCents} />
            <FeeLine label="Coordination fees" cents={result.totals.coordinationFeeTotalCents} />
            {result.totals.creditsAppliedCents > 0 ? (
              <FeeLine label="Munch Credits applied" cents={-result.totals.creditsAppliedCents} />
            ) : null}
            <div className="mt-2 flex items-center justify-between border-t border-stone-200 pt-2 font-semibold">
              <span>Total</span>
              <Money cents={result.totals.orderTotalCents} className="text-brand" />
            </div>
            {result.paystackSplit ? (
              <p className="mt-2 text-xs text-stone-400">
                Paystack split — restaurant {formatZar(result.paystackSplit.subaccountAmountCents)}, platform{" "}
                {formatZar(result.paystackSplit.mainAccountAmountCents)}, processing{" "}
                {formatZar(result.paystackSplit.chargeCents)}.
              </p>
            ) : null}
          </>
        ) : null}
      </div>
    </Card>
  );
}
