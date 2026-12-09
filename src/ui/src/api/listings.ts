import { client, dataOf, formBody, type Widened, withTuples } from "./client";
import type {
  CommonCopySummary,
  CreateListingRequest,
  EtsySectionsResponse,
  ListingDesignSummary,
  ListingDetail,
  ListingSummary,
} from "../types";

/* Each call here does more than call the client: it widens the answer's tuples, reads a 204,
   builds a form, or falls back to nothing when the read fails. */

export const listingPath = (name: string) => ({ params: { path: { name } } });

const detail = async (call: Promise<{ data?: Widened<ListingDetail> }>) =>
  withTuples<ListingDetail>(await dataOf(call));

export function getListing(name: string): Promise<ListingDetail> {
  return detail(client.GET("/api/listings/{name}", listingPath(name)));
}

export function patchListing(name: string, body: Record<string, unknown>): Promise<ListingDetail> {
  return detail(client.PATCH("/api/listings/{name}", { ...listingPath(name), body }));
}

/** `custom`: a draft with `kind: custom` and the default proofs (`?kind=custom`). */
export function getListingDraft(kind: "stock" | "custom" = "stock"): Promise<ListingDetail> {
  return detail(client.GET("/api/listing-draft", { params: { query: { kind } } }));
}

export function describeListingDraft(document: Record<string, unknown>): Promise<ListingDetail> {
  return detail(client.POST("/api/listing-draft", { body: { document } }));
}

/** An empty `name` in the answer means nothing was created. */
export function createListing(body: CreateListingRequest): Promise<ListingDetail> {
  return detail(client.POST("/api/listings", { body }));
}

export function renameListing(name: string, newName: string): Promise<ListingDetail> {
  const body = { new_name: newName };
  return detail(client.POST("/api/listings/{name}/rename", { ...listingPath(name), body }));
}

/** The listing's summary when it stays (deleted on Etsy only), or `null` once it is gone (a 204). */
export async function deleteListing(name: string): Promise<ListingSummary | null> {
  const { data } = await client.DELETE("/api/listings/{name}", listingPath(name));
  return (data as ListingSummary | undefined) ?? null;
}

/** The shop's shared copy; none when it can't be read. */
export function listCommonCopy(): Promise<CommonCopySummary[]> {
  return dataOf(client.GET("/api/common-copy")).catch(() => []);
}

/** The shop's Etsy sections; unavailable when they can't be read. */
export function listEtsySections(): Promise<EtsySectionsResponse> {
  return dataOf(client.GET("/api/etsy/sections")).catch(() => ({
    available: false,
    sections: [],
  }));
}

export function uploadListingDesign(file: File): Promise<ListingDesignSummary> {
  const form = new FormData();
  form.append("file", file);
  return dataOf(client.POST("/api/listing-designs", { body: formBody(form) }));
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
  const check = client.GET("/api/listings/{name}/scene-preview/check", {
    params: {
      path: { name: decodeURIComponent(name) },
      query: colour === null ? { template } : { template, colour },
    },
  });
  return check.then(
    ({ data }) => data?.changed === true,
    () => false,
  );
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

export function listingDesignThumbnailUrl(name: string): string {
  return `/api/listing-designs/${encodeURIComponent(name)}/thumbnail`;
}
