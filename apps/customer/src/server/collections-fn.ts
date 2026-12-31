/**
 * Curated collection pages (iteration 3 §3): resolves a src/lib/collections
 * definition against real supply, server-side, with the superuser client.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { PublicRestaurantDto } from "@munchmap/types";
import {
  collectionById,
  CURATED_COLLECTIONS,
  type CollectionDefinition,
} from "../lib/collections";
import {
  fetchProjectedRestaurants,
  fetchCuisineNamesMap,
  fetchProjectedMenuItems,
  filterCollection,
  superuserPb,
} from "./browse.server";

export interface CollectionPageData {
  found: boolean;
  definition: { id: string; title: string; description: string };
  restaurants: PublicRestaurantDto[];
}

export const collectionIds: string[] = CURATED_COLLECTIONS.map((c) => c.id);

export const collectionPageFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => z.object({ collectionId: z.string().min(1).max(40) }).parse(input))
  .handler(async ({ data }): Promise<CollectionPageData> => {
    const definition = collectionById(data.collectionId);
    if (!definition) {
      return {
        found: false,
        definition: { id: data.collectionId, title: "Collection", description: "" },
        restaurants: [],
      };
    }
    const pb = await superuserPb();
    const restaurants = await fetchProjectedRestaurants(pb, {
      // "New on MunchMap" = newest restaurants by creation.
      ...(definition.id === "newest" ? { sort: "-created" } : {}),
    });
    const [cuisineNames, menuItems] = await Promise.all([
      fetchCuisineNamesMap(pb),
      fetchProjectedMenuItems(pb),
    ]);
    const filtered = filterCollection(definition.id, { restaurants, cuisineNames, menuItems });
    return {
      found: true,
      definition: { id: definition.id, title: definition.title, description: definition.description },
      restaurants: filtered,
    };
  });
