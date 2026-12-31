/**
 * /food/{cuisine}/{area} SEO landing pages (iteration 3 §11): rendered ONLY
 * when real supply exists — >=1 active restaurant in that area with that
 * cuisine. Otherwise a noindex empty state.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { PB_COLLECTIONS } from "@munchmap/types";
import type { PublicRestaurantDto } from "@munchmap/types";
import { saCuisineBySlug, saCuisineName } from "../lib/sa-cuisines";
import {
  fetchProjectedRestaurants,
  fetchCuisineNamesMap,
  fetchLocationAreas,
  superuserPb,
} from "./browse.server";

const inputSchema = z.object({
  cuisine: z.string().min(1).max(60),
  area: z.string().min(1).max(120),
});

export interface FoodPageData {
  hasSupply: boolean;
  cuisineSlug: string;
  cuisineName: string;
  area: string;
  validArea: boolean;
  restaurants: PublicRestaurantDto[];
}

export const foodPageFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => inputSchema.parse(input))
  .handler(async ({ data }): Promise<FoodPageData> => {
    const pb = await superuserPb();
    const decodedArea = decodeURIComponent(data.area).replace(/"/g, "");
    const cuisineSlug = decodeURIComponent(data.cuisine);

    const taxonomy = saCuisineBySlug(cuisineSlug);
    if (!taxonomy) {
      return {
        hasSupply: false,
        cuisineSlug,
        cuisineName: saCuisineName(cuisineSlug),
        area: decodedArea,
        validArea: false,
        restaurants: [],
      };
    }

    // The area must exist in the locations collection (real area check).
    const areas = await fetchLocationAreas(pb);
    const areaMatch = areas.find((a) => a.toLowerCase() === decodedArea.toLowerCase());
    if (!areaMatch) {
      return {
        hasSupply: false,
        cuisineSlug,
        cuisineName: taxonomy.name,
        area: decodedArea,
        validArea: false,
        restaurants: [],
      };
    }

    // Real supply check: >=1 active restaurant in that area with that cuisine.
    const cuisine = await pb
      .collection(PB_COLLECTIONS.cuisines)
      .getFirstListItem(`slug = "${cuisineSlug}" && is_active = true`, { requestKey: null })
      .catch(() => null);
    if (!cuisine) {
      return {
        hasSupply: false,
        cuisineSlug,
        cuisineName: taxonomy.name,
        area: areaMatch,
        validArea: true,
        restaurants: [],
      };
    }
    const joins = await pb.collection(PB_COLLECTIONS.restaurantCuisines).getFullList({
      filter: `cuisine = "${cuisine.id}"`,
      requestKey: null,
    });
    const restaurantIds = joins.map((j) => j.restaurant);
    if (restaurantIds.length === 0) {
      return {
        hasSupply: false,
        cuisineSlug,
        cuisineName: taxonomy.name,
        area: areaMatch,
        validArea: true,
        restaurants: [],
      };
    }

    const restaurants = await fetchProjectedRestaurants(pb, {
      city: areaMatch,
      restaurantIds,
    });
    const cuisineNames = await fetchCuisineNamesMap(pb);
    return {
      hasSupply: restaurants.length > 0,
      cuisineSlug,
      cuisineName: taxonomy.name,
      area: areaMatch,
      validArea: true,
      restaurants: restaurants.map((r) => ({ ...r, cuisines: cuisineNames.get(r.id) ?? r.cuisines })),
    };
  });
