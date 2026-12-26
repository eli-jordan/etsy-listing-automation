import { fileUrl, SHOP } from "./files";
import {
  client,
  dataOf,
  formBody,
  type ReadHow,
  readHow,
  type Widened,
  withTuples,
} from "./client";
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

export function getListing(name: string, how: ReadHow = {}): Promise<ListingDetail> {
  return detail(client.GET("/api/listings/{name}", { ...listingPath(name), ...readHow(how) }));
}

/** `gallery`: the `media_version` that `body`'s `media` was edited from; a `412` when it is old. */
export function patchListing(
  name: string,
  body: Record<string, unknown>,
  gallery?: string,
): Promise<ListingDetail> {
  const params = {
    path: { name },
    ...(gallery && "media" in body ? { query: { media_version: gallery } } : {}),
  };
  return detail(client.PATCH("/api/listings/{name}", { params, body }));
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

export function listingScenePreviewUrl(
  listing: string,
  template: string,
  colour: string | null,
  cacheKey: string,
  scale: "tile" | "editor" | "full" = "full",
  entry: string | null = null,
  layers = false,
): string {
  const params = new URLSearchParams({ template });
  if (colour) params.set("colour", colour);
  if (scale !== "full") params.set("scale", scale);
  params.set("v", cacheKey);
  if (entry !== null) params.set("entry", entry);
  // The entry's layers drawn over its scene (technical design, *API*).
  if (entry !== null && layers) params.set("layers", "1");
  return `/api/listings/${encodeURIComponent(listing)}/scene-preview?${params.toString()}`;
}

/** A canvas image: its layers over the blank canvas. `cacheKey` is its picture version. */
export function listingCanvasPreviewUrl(
  listing: string,
  entry: string,
  cacheKey: string,
  scale: "tile" | "editor" | "full" = "full",
  layers = true,
): string {
  const params = new URLSearchParams({ entry });
  if (scale !== "full") params.set("scale", scale);
  params.set("v", cacheKey);
  // The blank canvas alone, for the image editor to draw the layers over.
  if (!layers) params.set("layers", "0");
  return `/api/listings/${encodeURIComponent(listing)}/canvas-preview?${params.toString()}`;
}

/** Whether the scene behind `url` was drawn from stale remembered pixel digests. */
export async function scenePreviewChanged(url: string, how: ReadHow = {}): Promise<boolean> {
  const match = /^\/api\/listings\/([^/?]+)\/scene-preview\?(.*)$/.exec(url);
  const [, name, query] = match ?? [];
  if (name === undefined || query === undefined) return false;
  const params = new URLSearchParams(query);
  const template = params.get("template");
  if (template === null) return false;
  const colour = params.get("colour");
  const entry = params.get("entry");
  const check = client.GET("/api/listings/{name}/scene-preview/check", {
    ...readHow(how),
    params: {
      path: { name: decodeURIComponent(name) },
      query: {
        template,
        ...(colour === null ? {} : { colour }),
        ...(entry === null ? {} : { entry }),
      },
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
  entry: string | null = null,
): string {
  const params = new URLSearchParams({ template, v: cacheKey });
  if (colour) params.set("colour", colour);
  if (placement) params.set("placement", placement);
  if (entry !== null) params.set("entry", entry);
  return `/api/listings/${encodeURIComponent(listing)}/scene-artwork?${params.toString()}`;
}

export function listingDesignThumbnailUrl(name: string, version?: string | null): string {
  return fileUrl("designs", SHOP, name, {
    thumbnail: true,
    ...(version ? { version } : {}),
  });
}

export function listingDesignPreviewUrl(name: string, version?: string | null): string {
  return fileUrl("designs", SHOP, name, {
    preview: true,
    ...(version ? { version } : {}),
  });
}
