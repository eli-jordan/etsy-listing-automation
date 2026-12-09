import { queryOptions } from "@tanstack/react-query";
import type { ListingDesignSummary } from "../types";
import { listDesigns, listTemplates } from "./calibrator";
import {
  getWorkspace,
  listEtsySections,
  listGarmentProfiles,
  listListingDesigns,
  listListings,
} from "./listings";
import { listOrders } from "./orders";

/* The queries more than one component reads, so they share one key and one load. Each calls
   its API function when it runs, so a test that spies on one is heard. */

export const templatesQuery = queryOptions({
  queryKey: ["templates"],
  queryFn: () => listTemplates(),
});

/** The calibrator's test designs. */
export const testDesignsQuery = queryOptions({
  queryKey: ["test-designs"],
  queryFn: () => listDesigns(),
});

export const garmentProfilesQuery = queryOptions({
  queryKey: ["garment-profiles"],
  queryFn: () => listGarmentProfiles(),
});

export const NO_DESIGNS: ListingDesignSummary[] = [];

/** The design library; empty when it can't be read. */
export const designLibraryQuery = queryOptions({
  queryKey: ["listing-designs"],
  queryFn: () => listListingDesigns().catch(() => NO_DESIGNS),
});

export const listingsQuery = queryOptions({
  queryKey: ["listings"],
  queryFn: () => listListings(),
});

export const workspaceQuery = queryOptions({
  queryKey: ["workspace"],
  queryFn: () => getWorkspace(),
});

export const etsySectionsQuery = queryOptions({
  queryKey: ["etsy-sections"],
  queryFn: () => listEtsySections(),
});

export const ordersQuery = queryOptions({ queryKey: ["orders"], queryFn: () => listOrders() });
