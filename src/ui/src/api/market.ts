import { client, dataOrNull } from "./client";
import type { MarketSnapshot } from "../types";

/** The listing's market snapshot, or `null` when it has none yet. */
export function getMarketSnapshot(listing: string): Promise<MarketSnapshot | null> {
  return dataOrNull(
    client.GET("/api/listings/{name}/market", { params: { path: { name: listing } } }),
  );
}
