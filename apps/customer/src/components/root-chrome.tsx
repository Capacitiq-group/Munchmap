/**
 * Root chrome (iteration-13): hosts the ONE global cart drawer (§33/§35)
 * driven by the cart-drawer store, and fires the environment-gated page-view
 * analytics (§40) on every route change. Mounted from the root route so the
 * drawer and badge are available on every page without per-page wiring.
 */
import { useEffect, useState } from "react";
import { useLocation } from "@tanstack/react-router";
import { getPb } from "../lib/pocketbase";
import { trackPageView } from "../lib/analytics";
import { cartDrawerVersion, closeCartDrawer, isCartDrawerOpen, subscribeCartDrawer } from "../lib/cart-drawer-store";
import { CartDrawer } from "./cart-drawer";

export function RootChrome() {
  const [open, setOpen] = useState(isCartDrawerOpen());
  const [, setVersion] = useState(cartDrawerVersion());
  const pathname = useLocation({ select: (l) => l.pathname });

  useEffect(() => subscribeCartDrawer(() => setOpen(isCartDrawerOpen())), []);

  // §40: environment-gated page-view tracking.
  useEffect(() => {
    trackPageView(pathname);
  }, [pathname]);

  const drawer =
    open || true ? (
      <CartDrawer
        open={open}
        onClose={() => {
          closeCartDrawer();
          setOpen(false);
        }}
        onChange={() => {
          setVersion((v) => v + 1);
        }}
        onCheckout={(restaurantId) => {
          closeCartDrawer();
          setOpen(false);
          void (async () => {
            const pb = getPb();
            const rec = await pb.collection("restaurants").getOne(restaurantId, { fields: "slug" }).catch(() => null);
            if (rec?.slug) window.location.assign(`/restaurant/${String(rec.slug)}?checkout=1`);
          })();
        }}
      />
    ) : null;

  return drawer;
}
