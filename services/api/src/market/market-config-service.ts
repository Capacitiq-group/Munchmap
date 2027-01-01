/**
 * market_config loader (iteration-10 §3.3). Fail-loud: no silent defaults.
 * The ZA seed lives in packages/fees/src/market-config.ts and is used ONLY
 * to bootstrap the market_config row (bootstrap-pilot / seed); runtime reads
 * the collection. Cached for 60s per process.
 */

import { PB_COLLECTIONS } from "@numo/types";
import type PocketBase from "pocketbase";
import type { MarketConfig } from "@numo/fees";

export class MarketConfigError extends Error {
  constructor(message: string) {
    super(`market_config missing or invalid — run bootstrap-pilot (iteration-10 §3.2): ${message}`);
  }
}

let cache: { config: MarketConfig; loadedAt: number } | null = null;
const CACHE_MS = 60_000;

export function resetMarketConfigCache(): void {
  cache = null;
}

export async function getMarketConfig(pb: PocketBase): Promise<MarketConfig> {
  if (cache && Date.now() - cache.loadedAt < CACHE_MS) return cache.config;
  const rows = await pb
    .collection(PB_COLLECTIONS.marketConfig)
    .getList(1, 1, { filter: `code = "ZA"`, requestKey: null })
    .catch(() => null);
  const row = rows?.items[0];
  if (!row) throw new MarketConfigError("no ZA row");
  const config = row.config as unknown as MarketConfig;
  if (!config?.currency || !config?.low_order_fee_amount_minor || !Array.isArray(config?.coordination_fee_tiers)) {
    throw new MarketConfigError("invalid config document");
  }
  cache = { config, loadedAt: Date.now() };
  return config;
}

/** Creates/refreshes the ZA market_config row from the seed (bootstrap only). */
export async function seedMarketConfig(pb: PocketBase, config: MarketConfig): Promise<void> {
  const existing = await pb
    .collection(PB_COLLECTIONS.marketConfig)
    .getList(1, 1, { filter: `code = "${config.code}"`, requestKey: null });
  if (existing.items.length > 0) {
    await pb.collection(PB_COLLECTIONS.marketConfig).update(existing.items[0]!.id, {
      config,
      version: config.version,
    });
  } else {
    await pb.collection(PB_COLLECTIONS.marketConfig).create({ code: config.code, config, version: config.version });
  }
}
