import { api, dataOr, detailMessage, formBody, withTuples } from "./client";
import type {
  CommonCopySummary,
  MediaFileSummary,
  CreateListingRequest,
  EtsySectionSummary,
  EtsySectionsResponse,
  GarmentProfileSummary,
  ListingDesignSummary,
  ListingDetail,
  ListingSummary,
  PricingPlanSummary,
  WorkspaceSummary,
} from "../types";

export class ListingsApiError extends Error {}

const dataOf = dataOr(ListingsApiError);

export async function listListings(): Promise<ListingSummary[]> {
  return dataOf(await api.GET("/api/listings"), "could not load listings");
}

export async function getListing(name: string): Promise<ListingDetail> {
  return withTuples<ListingDetail>(
    dataOf(
      await api.GET("/api/listings/{name}", {
        params: { path: { name } },
      }),
      `could not load listing ${name}`,
    ),
  );
}

export async function tryGetListing(name: string): Promise<ListingDetail | null> {
  const { data, error, response } = await api.GET("/api/listings/{name}", {
    params: { path: { name } },
  });
  if (response.status === 404) return null;
  if (error || !data) throw new ListingsApiError(`could not load listing ${name}`);
  return withTuples<ListingDetail>(data);
}

export async function patchListing(
  name: string,
  patch: Record<string, unknown>,
): Promise<ListingDetail> {
  return withTuples<ListingDetail>(
    dataOf(
      await api.PATCH("/api/listings/{name}", {
        params: { path: { name } },
        body: patch,
      }),
      `could not save listing ${name}`,
    ),
  );
}

/** `custom`: a draft with `kind: custom` and the default proofs (`?kind=custom`). */
export async function getListingDraft(kind: "stock" | "custom" = "stock"): Promise<ListingDetail> {
  return withTuples<ListingDetail>(
    dataOf(
      await api.GET("/api/listing-draft", {
        params: { query: { kind } },
      }),
      "could not start a new listing",
    ),
  );
}

export async function describeListingDraft(
  document: Record<string, unknown>,
): Promise<ListingDetail> {
  return withTuples<ListingDetail>(
    dataOf(
      await api.POST("/api/listing-draft", { body: { document } }),
      "could not check the draft",
    ),
  );
}

/** An empty `name` in the answer means nothing was created. */
export async function createListing(body: CreateListingRequest): Promise<ListingDetail> {
  return withTuples<ListingDetail>(
    dataOf(await api.POST("/api/listings", { body }), "could not create listing"),
  );
}

export async function deleteListing(name: string): Promise<ListingSummary | null> {
  const { data, error, response } = await api.DELETE("/api/listings/{name}", {
    params: { path: { name } },
  });
  if (response?.status === 204) return null;
  if (error || !data) throw new ListingsApiError(`could not delete listing ${name}`);
  return data as ListingSummary;
}

export async function renameListing(name: string, newName: string): Promise<ListingDetail> {
  return withTuples<ListingDetail>(
    dataOf(
      await api.POST("/api/listings/{name}/rename", {
        params: { path: { name } },
        body: { new_name: newName },
      }),
      `could not rename ${name} to ${newName}`,
    ),
  );
}

/** A custom listing whose draft was deleted on Etsy: **Create it again** (the next deploy makes
 * a new draft) or **Unlink** (it stays here, undeployed, with its Etsy ids cleared). */
export async function relinkDeletedListing(
  name: string,
  choice: "recreate" | "unlink",
): Promise<void> {
  const { error } = await api.POST("/api/listings/{name}/deleted-on-etsy", {
    params: { path: { name } },
    body: { choice },
  });
  if (error) throw new ListingsApiError(detailMessage(error, `could not ${choice} ${name}`));
}

export async function listGarmentProfiles(): Promise<GarmentProfileSummary[]> {
  return dataOf(await api.GET("/api/garment-profiles"), "could not load garment profiles");
}

export async function listPricingPlans(garmentProfile: string): Promise<PricingPlanSummary[]> {
  return dataOf(
    await api.GET("/api/pricing-plans", {
      params: { query: { garment_profile: garmentProfile } },
    }),
    "could not load pricing plans",
  );
}

export async function listCommonMedia(): Promise<MediaFileSummary[]> {
  return dataOf(await api.GET("/api/common-media"), "could not load shared files");
}

export async function listListingMediaFiles(listing: string): Promise<MediaFileSummary[]> {
  return dataOf(
    await api.GET("/api/listings/{listing}/media-files", {
      params: { path: { listing } },
    }),
    "could not load this listing's files",
  );
}

export function escapedEachSegment(name: string): string {
  return name.split("/").map(encodeURIComponent).join("/");
}

/** Images only: a video answers 415, since a `<video>` draws its own poster. */
export function listingMediaThumbnailUrl(listing: string, name: string): string {
  return `/api/listings/${encodeURIComponent(listing)}/media-files/${escapedEachSegment(name)}/thumbnail`;
}

export function listingMediaFileUrl(listing: string, name: string): string {
  return `/api/listings/${encodeURIComponent(listing)}/media-files/${escapedEachSegment(name)}/file`;
}

export function listingScenePreviewUrl(
  listing: string,
  template: string,
  colour: string | null,
  cacheKey: string,
  scale: "editor" | "full" = "full",
): string {
  const params = new URLSearchParams({ template });
  if (colour) params.set("colour", colour);
  if (scale === "editor") params.set("scale", scale);
  params.set("v", cacheKey);
  return `/api/listings/${encodeURIComponent(listing)}/scene-preview?${params.toString()}`;
}

/** Whether the scene behind `url` was drawn from stale remembered pixel digests. */
export async function scenePreviewChanged(url: string): Promise<boolean> {
  const match = /^\/api\/listings\/([^/?]+)\/scene-preview\?(.*)$/.exec(url);
  const [, name, query] = match ?? [];
  if (name === undefined || query === undefined) return false;
  const params = new URLSearchParams(query);
  const template = params.get("template");
  if (template === null) return false;
  const colour = params.get("colour");
  const { data, error } = await api.GET("/api/listings/{name}/scene-preview/check", {
    params: {
      path: { name: decodeURIComponent(name) },
      query: colour === null ? { template } : { template, colour },
    },
  });
  return !error && data?.changed === true;
}

export function listingSceneArtworkUrl(
  listing: string,
  template: string,
  colour: string | null,
  placement: string | null,
  cacheKey: string,
): string {
  const params = new URLSearchParams({ template, v: cacheKey });
  if (colour) params.set("colour", colour);
  if (placement) params.set("placement", placement);
  return `/api/listings/${encodeURIComponent(listing)}/scene-artwork?${params.toString()}`;
}

export function commonMediaThumbnailUrl(name: string): string {
  return `/api/common-media/${escapedEachSegment(name)}/thumbnail`;
}

export function commonMediaFileUrl(name: string): string {
  return `/api/common-media/${escapedEachSegment(name)}/file`;
}

export async function listCommonCopy(): Promise<CommonCopySummary[]> {
  try {
    const { data, error } = await api.GET("/api/common-copy");
    if (error || !data) return [];
    return data;
  } catch {
    return [];
  }
}

export async function getWorkspace(): Promise<WorkspaceSummary> {
  return dataOf(await api.GET("/api/workspace"), "could not load the workspace");
}

export function listingDesignThumbnailUrl(name: string): string {
  return `/api/listing-designs/${encodeURIComponent(name)}/thumbnail`;
}

export async function listListingDesigns(): Promise<ListingDesignSummary[]> {
  return dataOf(await api.GET("/api/listing-designs"), "could not load listing designs");
}

export async function uploadListingDesign(file: File): Promise<ListingDesignSummary> {
  const form = new FormData();
  form.append("file", file);
  const { data, error } = await api.POST("/api/listing-designs", { body: formBody(form) });
  if (!data) throw new ListingsApiError(detailMessage(error, `could not upload ${file.name}`));
  return data;
}

export async function listEtsySections(): Promise<EtsySectionsResponse> {
  try {
    const { data, error } = await api.GET("/api/etsy/sections");
    if (error || !data) return { available: false, sections: [] };
    return data;
  } catch {
    return { available: false, sections: [] };
  }
}

export async function createEtsySection(title: string): Promise<EtsySectionSummary> {
  return dataOf(
    await api.POST("/api/etsy/sections", {
      body: { title },
    }),
    "could not create Etsy section",
  );
}
