import { queryOptions } from "@tanstack/react-query";
import type { ListingDesignSummary } from "../types";
import { $api, apiQuery, client, dataOf } from "./client";
import { listEtsySections } from "./listings";

/* The queries more than one component reads, so they share one key and one load. */

export const templatesQuery = apiQuery($api.queryOptions("get", "/api/templates"));

/** The calibrator's test designs. */
export const testDesignsQuery = apiQuery($api.queryOptions("get", "/api/designs"));

export const garmentProfilesQuery = queryOptions({
  queryKey: ["garment-profiles"],
  queryFn: () => dataOf(client.GET("/api/garment-profiles")),
});

export const NO_DESIGNS: ListingDesignSummary[] = [];

/** The design library; empty when it can't be read. */
export const designLibraryQuery = queryOptions({
  queryKey: ["listing-designs"],
  queryFn: () => dataOf(client.GET("/api/listing-designs")).catch(() => NO_DESIGNS),
});

export const listingsQuery = queryOptions({
  queryKey: ["listings"],
  queryFn: () => dataOf(client.GET("/api/listings")),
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
