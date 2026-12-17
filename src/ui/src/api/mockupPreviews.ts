import type { components } from "./schema";

/** A mockup template and the position on it: a listing's proof mockup or an order's own. */
export type MockupChoice = components["schemas"]["ProofMockup"];

const BASE = "/api/mockup-preview";

export type MockupPreviewScale = "tile" | "editor" | "full";

export interface MockupPreviewOptions {
  scale?: MockupPreviewScale;
  /** Cache-busting token (such as a proof's `made_at`) so replaced files reload. */
  version?: string | null;
}

/** `design` (see `orderDesign` and `listingDesign`) on `template` in `colour`, at `position` or the template's own boxes. */
export function mockupPreviewUrl(
  design: string,
  template: string,
  colour: string | null,
  position: MockupChoice["position"],
  { scale, version }: MockupPreviewOptions = {},
): string {
  const params = new URLSearchParams({ design, template });
  if (colour !== null) params.set("colour", colour);
  if (position != null) params.set("position", JSON.stringify(position));
  if (scale && scale !== "full") params.set("scale", scale);
  if (version) params.set("v", version);
  return `${BASE}?${params.toString()}`;
}

/** `design` as Position mode draws it under a drag. */
export function mockupArtworkUrl(design: string): string {
  return `${BASE}/artwork?${new URLSearchParams({ design }).toString()}`;
}

/** An order's picture as a mockup design: `path` as the order names it for
 * `orderImageUrl` (`versions/<id>.png`, or a `photo/…`). */
export function orderDesign(receipt: number, path: string): string {
  return `orders/${receipt}/${path}`;
}

/** An image among a listing's files as a mockup design, such as a sample's proof. */
export function listingDesign(listing: string, path: string): string {
  return `listings/${listing}/${path}`;
}

/** `template` in `colour` with a dashed outline where a design prints, at the editor's size:
 * what a listing that designs per order previews before it has a sample. */
export function printAreaUrl(template: string, colour: string | null): string {
  const params = new URLSearchParams({ template, scale: "editor" });
  if (colour !== null) params.set("colour", colour);
  return `${BASE}/print-area?${params.toString()}`;
}
