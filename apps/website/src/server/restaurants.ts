/**
 * Featured restaurants strip for the landing page — the same public
 * projection pattern as apps/customer: superuser client SERVER-SIDE, active
 * restaurants only, projected to a minimal public card shape (raw records
 * never leave the server; bank/KYC/owner/internal fields are structurally
 * absent). Up to 6 restaurants, top-rated first.
 */
import { createServerFn } from "@tanstack/react-start";
import { getPocketbaseEnv } from "@numo/api";
import { getSuperuserClient } from "@numo/types";
import { absoluteFileUrl } from "../lib/file-url";

export interface FeaturedRestaurant {
  name: string;
  slug: string;
  city: string;
  cuisines: string[];
  logoUrl: string;
  coverImageUrl: string;
  averageRating: number;
  reviewCount: number;
}

export interface FeaturedData {
  found: boolean;
  restaurants: FeaturedRestaurant[];
}

export const featuredRestaurantsFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<FeaturedData> => {
    try {
      const pb = await getSuperuserClient(getPocketbaseEnv());
      const records = await pb.collection("restaurants").getFullList({
        filter: 'status = "active"',
        expand: "location",
        sort: "-average_rating",
        perPage: 20,
        requestKey: null,
      });

      const restaurantIds = records.map((r) => String(r.id));
      const cuisineNames = new Map<string, string[]>();
      if (restaurantIds.length > 0) {
        const joins = await pb.collection("restaurant_cuisines").getFullList({
          filter: restaurantIds.map((id) => `restaurant = "${id}"`).join(" || "),
          expand: "cuisine",
          requestKey: null,
        });
        for (const join of joins) {
          const cuisine = join.expand?.cuisine;
          if (!cuisine || cuisine.is_active === false) continue;
          const list = cuisineNames.get(String(join.restaurant)) ?? [];
          list.push(String(cuisine.name ?? ""));
          cuisineNames.set(String(join.restaurant), list);
        }
      }

      const restaurants: FeaturedRestaurant[] = records.slice(0, 6).map((r) => ({
        name: String(r.name ?? ""),
        slug: String(r.slug ?? ""),
        city: String(r.expand?.location?.city ?? ""),
        cuisines: (cuisineNames.get(String(r.id)) ?? []).slice(0, 3),
        logoUrl: r.logo
          ? absoluteFileUrl("restaurants", String(r.id), String(r.logo))
          : "",
        coverImageUrl: r.cover_image
          ? absoluteFileUrl("restaurants", String(r.id), String(r.cover_image))
          : "",
        averageRating: Number(r.average_rating ?? 0),
        reviewCount: Number(r.review_count ?? 0),
      }));

      return { found: restaurants.length > 0, restaurants };
    } catch {
      // PocketBase not reachable -> friendly "coming soon" strip.
      return { found: false, restaurants: [] };
    }
  },
);
