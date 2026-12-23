import { queryOptions } from "@tanstack/react-query";
import type { ListingDesignSummary } from "../types";
import { $api, apiQuery, client, dataOf, type ReadHow } from "./client";
import { listGraphicComponents } from "./layers";
import { getListing, listEtsySections } from "./listings";
import { getOrder } from "./orders";

/* The queries more than one component reads, so they share one key and one load. */

/** How long the listing editor's catalogs count as fresh: long enough that the reads the
 * editor starts beside the listing's own are not asked again when its tabs mount. */
export const CATALOG_FRESH_MS = 5_000;

export const templatesQuery = queryOptions({
  ...apiQuery($api.queryOptions("get", "/api/templates")),
  staleTime: CATALOG_FRESH_MS,
});

/** The calibrator's test designs. */
export const testDesignsQuery = apiQuery($api.queryOptions("get", "/api/designs"));

export const garmentProfilesQuery = queryOptions({
  queryKey: ["garment-profiles"],
  queryFn: () => dataOf(client.GET("/api/garment-profiles")),
  staleTime: CATALOG_FRESH_MS,
});

export const NO_DESIGNS: ListingDesignSummary[] = [];

/** The design library; empty when it can't be read. */
export const designLibraryQuery = queryOptions({
  queryKey: ["listing-designs"],
  queryFn: () => dataOf(client.GET("/api/listing-designs")).catch(() => NO_DESIGNS),
  staleTime: CATALOG_FRESH_MS,
});

/** The Listing templates page's cards, each with its batch count and design minimum. */
export const listingTemplatesQuery = queryOptions({
  queryKey: ["listing-templates"],
  queryFn: () => dataOf(client.GET("/api/listing-templates")),
});

export const listingsQuery = queryOptions({
  queryKey: ["listings"],
  queryFn: () => dataOf(client.GET("/api/listings")),
});

export const graphicComponentsQuery = queryOptions({
  queryKey: ["graphic-components"],
  queryFn: () => listGraphicComponents(),
});

/** The components without their usage counts, which the image editor never shows. Under
 * `graphicComponentsQuery`'s key, so invalidating the library refreshes it too. */
export const graphicComponentDefinitionsQuery = queryOptions({
  queryKey: [...graphicComponentsQuery.queryKey, "definitions"],
  queryFn: () => listGraphicComponents(false),
});

export const workspaceQuery = queryOptions({
  queryKey: ["workspace"],
  queryFn: () => dataOf(client.GET("/api/workspace")),
});

export const etsySectionsQuery = queryOptions({
  queryKey: ["etsy-sections"],
  queryFn: () => listEtsySections(),
});

export const ordersQuery = apiQuery($api.queryOptions("get", "/api/orders"));

export const batchesQuery = apiQuery($api.queryOptions("get", "/api/batches"));

/** One order's page: the order page reads it, and every write to the receipt shows its answer
 * there. */
export const orderPageQuery = (receipt: number, how: ReadHow = {}) =>
  queryOptions({ queryKey: ["order-page", receipt], queryFn: () => getOrder(receipt, how) });

/** The listing a regular order's item was bought from, for its picture. */
export const orderListingQuery = (name: string, how: ReadHow = {}) =>
  queryOptions({ queryKey: ["order-listing", name], queryFn: () => getListing(name, how) });
