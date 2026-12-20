import { isMockup, mediaLabel } from "../../media";
import type { ListingDetail, MediaEntry } from "../../types";
import { addEveryMissingColour, settleGallery } from "./mediaEdits";

/**
 * `core/config/listing.py`'s validator refuses a document whose `media[]`,
 * `design{}` or `price_overrides{}` names a colour the listing no longer
 * sells, so dropping a colour drops what depended on it, in the same patch. A colour put
 * on sale while colour swatches are on gets its swatch photo, in the same patch too.
 */
export function selectColours(detail: ListingDetail, next: string[]): Record<string, unknown> {
  const kept = new Set(next);
  const dropped = detail.colors.filter((colour) => !kept.has(colour));
  const patch: Record<string, unknown> = { colors: next };
  const gone = new Set(dropped);
  const left = detail.media.filter(
    (entry: MediaEntry) => !isMockup(entry) || !entry.colour || !gone.has(entry.colour),
  );
  const media = left.length === detail.media.length ? left : (settleGallery(left) ?? []);
  const withSwatches = swatchPhotosFor(detail, media, next) ?? media;
  if (withSwatches !== media || media.length !== detail.media.length) patch.media = withSwatches;
  if (dropped.length === 0) return patch;

  const design = withoutKeys(detail.design, gone);
  if (design !== null) patch.design = design;

  const prices = withoutKeys(detail.price_overrides, gone);
  if (prices !== null) patch.price_overrides = prices;

  return patch;
}

/** `media` with a swatch photo for each colour `next` puts on sale, while colour swatches are
 * on and there is room: `null` when nothing is added. A colour with no room still goes on sale,
 * and the images list says it has no swatch photo. */
function swatchPhotosFor(
  detail: ListingDetail,
  media: MediaEntry[],
  next: readonly string[],
): MediaEntry[] | null {
  const template = detail.etsy.variation_images;
  if (!template) return null;
  const added = next.filter((colour) => !detail.colors.includes(colour));
  const patch = addEveryMissingColour({ media, colors: added, etsy: detail.etsy }, template);
  return patch === null ? null : (patch.media as MediaEntry[]);
}

/** The colours still on after switching to a garment that offers `offered`: those already on
 * that it also offers. A new listing has none on, so it starts with every colour off. */
export function coloursKeptOn(detail: ListingDetail, offered: readonly string[]): string[] {
  const kept = new Set(offered);
  return detail.colors.filter((colour) => kept.has(colour));
}

export function selectGarmentProfile(
  detail: ListingDetail,
  name: string,
  offered: readonly string[],
): Record<string, unknown> {
  return { garment_profile: name, ...selectColours(detail, coloursKeptOn(detail, offered)) };
}

function withoutKeys<T>(
  record: Record<string, T> | undefined,
  dropped: Set<string>,
): Record<string, T> | null {
  if (!record) return null;
  const entries = Object.entries(record).filter(([colour]) => !dropped.has(colour));
  if (entries.length === Object.keys(record).length) return null;
  return Object.fromEntries(entries);
}

/** The labels of the images with layers that `next` colours would delete, layer files and all:
 * what the seller is asked to confirm first. */
export function layeredImagesLostBy(detail: ListingDetail, next: string[]): string[] {
  const kept = new Set(next);
  return detail.media
    .filter((entry) => isMockup(entry) && entry.layers && entry.colour && !kept.has(entry.colour))
    .map(mediaLabel);
}

export function mediaLostBy(detail: ListingDetail, next: string[]): number {
  const patch = selectColours(detail, next);
  const media = patch.media as MediaEntry[] | undefined;
  return media === undefined ? 0 : detail.media.length - media.length;
}
