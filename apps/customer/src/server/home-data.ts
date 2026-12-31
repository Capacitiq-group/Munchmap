/**
 * Home dashboard (iteration 3 §1): one server function for the conditional
 * top block and the sections below it.
 *
 *  - Active order (champion OR participant, active statuses) => status/ETA
 *    card. ELSE "Order again" from the last completed order + discovery
 *    strip. NEVER both (the page renders exactly one of the two).
 *  - "Deals worth grabbing": active promotions of active restaurants +
 *    active platform vouchers (projected deal shapes only).
 *  - "Popular near you": top-rated active restaurants (projected).
 *  - Curated collections come from src/lib/collections.ts definitions.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getPocketbaseEnv } from "@munchmap/api";
import { PB_COLLECTIONS, createUserClient, getSuperuserClient } from "@munchmap/types";
import type { PublicRestaurantDto } from "@munchmap/types";
import { ACTIVE_ORDER_STATUSES, COMPLETED_ORDER_STATUSES } from "../lib/order-timeline";
import { CURATED_COLLECTIONS } from "../lib/collections";
import { SA_CUISINES } from "../lib/sa-cuisines";
import {
  fetchProjectedRestaurants,
  fetchActivePromotions,
  fetchActiveVouchers,
  fetchCuisineNamesMap,
  superuserPb,
  type DealCard,
} from "./browse.server";

const inputSchema = z.object({ token: z.string().optional() });

export interface HomeActiveOrder {
  orderId: string;
  orderReference: string;
  restaurantName: string;
  restaurantSlug: string;
  status: string;
  deliveryMode: string;
  etaMinutes: number;
  submittedAt: string;
}

export interface HomeLastOrder {
  orderId: string;
  orderReference: string;
  restaurantName: string;
  restaurantSlug: string;
  completedAt: string;
}

export interface HomeDeals {
  deals: DealCard[];
}

export interface HomeData {
  userSignedIn: boolean;
  activeOrder: HomeActiveOrder | null;
  lastCompletedOrder: HomeLastOrder | null;
  deals: DealCard[];
  popular: PublicRestaurantDto[];
  collections: Array<{ id: string; title: string; description: string }>;
  cuisines: Array<{ name: string; slug: string; blurb: string }>;
}

export const homeDataFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => inputSchema.parse(input))
  .handler(async ({ data }): Promise<HomeData> => {
    const env = getPocketbaseEnv();
    const pb = await superuserPb();

    let userId: string | null = null;
    if (data.token) {
      const userPb = createUserClient(env, data.token);
      const auth = await userPb.collection(PB_COLLECTIONS.users).authRefresh().catch(() => null);
      userId = auth?.record.id ?? null;
    }

    // ---- conditional top block: active order OR last completed order ----
    let activeOrder: HomeActiveOrder | null = null;
    let lastCompletedOrder: HomeLastOrder | null = null;
    if (userId) {
      const mine = await pb.collection(PB_COLLECTIONS.orders).getFullList({
        filter: `champion_user = "${userId}"`,
        sort: "-submitted_at",
        expand: "restaurant",
        requestKey: null,
      });
      const participantRows = await pb.collection(PB_COLLECTIONS.orderParticipants).getFullList({
        filter: `user = "${userId}"`,
        expand: "order.restaurant",
        requestKey: null,
      });
      const viaParticipants = participantRows
        .map((row) => row.expand?.order)
        .filter((o) => Boolean(o));

      const active = [...mine, ...viaParticipants]
        .filter((o) => ACTIVE_ORDER_STATUSES.includes(String(o.status)))
        .sort((a, b) => String(b.submitted_at ?? "").localeCompare(String(a.submitted_at ?? "")))[0];
      if (active) {
        const restaurant = active.expand?.restaurant;
        activeOrder = {
          orderId: String(active.id),
          orderReference: String(active.order_reference ?? ""),
          restaurantName: String(restaurant?.name ?? "Restaurant"),
          restaurantSlug: String(restaurant?.slug ?? ""),
          status: String(active.status ?? ""),
          deliveryMode: String(active.delivery_mode ?? "collection"),
          etaMinutes: Number(restaurant?.estimated_preparation_minutes ?? 0),
          submittedAt: String(active.submitted_at ?? ""),
        };
      } else {
        const completed = [...mine, ...viaParticipants]
          .filter((o) => COMPLETED_ORDER_STATUSES.includes(String(o.status)))
          .sort((a, b) => String(b.updated ?? "").localeCompare(String(a.updated ?? "")))[0];
        if (completed) {
          const restaurant = completed.expand?.restaurant;
          lastCompletedOrder = {
            orderId: String(completed.id),
            orderReference: String(completed.order_reference ?? ""),
            restaurantName: String(restaurant?.name ?? "Restaurant"),
            restaurantSlug: String(restaurant?.slug ?? ""),
            completedAt: String(completed.updated ?? ""),
          };
        }
      }
    }

    // ---- sections below ----
    const [deals, popular, cuisineNames] = await Promise.all([
      (async (): Promise<DealCard[]> => {
        const [promos, vouchers] = await Promise.all([
          fetchActivePromotions(pb),
          fetchActiveVouchers(pb),
        ]);
        // interleaved so the strip mixes restaurant promos and vouchers
        const merged: DealCard[] = [];
        const maxLen = Math.max(promos.length, vouchers.length);
        for (let i = 0; i < maxLen; i++) {
          if (promos[i]) merged.push(promos[i]!);
          if (vouchers[i]) merged.push(vouchers[i]!);
        }
        return merged;
      })(),
      fetchProjectedRestaurants(pb),
      fetchCuisineNamesMap(pb),
    ]);
    const popularProjected = popular.slice(0, 6).map((r) => ({ ...r, cuisines: cuisineNames.get(r.id) ?? r.cuisines }));

    return {
      userSignedIn: Boolean(userId),
      activeOrder,
      lastCompletedOrder,
      deals,
      popular: popularProjected,
      collections: CURATED_COLLECTIONS.map((c) => ({ id: c.id, title: c.title, description: c.description })),
      cuisines: SA_CUISINES.map((c) => ({ name: c.name, slug: c.slug, blurb: c.blurb })),
    };
  });
