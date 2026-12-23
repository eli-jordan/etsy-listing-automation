import {
  isCustomOrder,
  orderImageUrl,
  type CustomOrderPage,
  type OrderPage,
  type OrderVersion,
} from "../../api/orders";
import { galleryPicture, isMockup, mediaKind } from "../../media";
import type { ListingDetail, MediaEntry, TemplateMediaEntry } from "../../types";
import { buyerPhoto } from "./orderText";
import { mockupOf, versionFile } from "./versionUrls";

export interface ShownVersion {
  version: OrderVersion;
  design: string;
  thumbnail: string;
  /** None until the order or its listing has a mockup. */
  mockup: string | null;
}

/** Whether the seller has several versions to pick from, as the server says. */
export const choosing = (page: CustomOrderPage): boolean =>
  Object.keys(page.custom.presentation.send_labels).length > 0;

/** The versions a custom order's page shows, the current one first and alone unless the seller is
 * choosing, or the buyer's photo until there is one. */
export function designShown(page: CustomOrderPage): {
  versions: ShownVersion[];
  photo: string | null;
} {
  const { order } = page.custom;
  const photo = buyerPhoto(order);
  // Retention deleted them all.
  if (order.buyer_data_deleted_at) return { versions: [], photo: null };
  const current = order.versions.filter(({ id }) => id === order.current_version);
  const others = order.versions.filter(({ id }) => id !== order.current_version);
  const versions = [...current, ...(choosing(page) ? others : [])].map((version) => ({
    version,
    design: versionFile(order, version, "editor"),
    thumbnail: versionFile(order, version, "thumbnail"),
    mockup: mockupOf(page, version),
  }));
  if (versions.length > 0) return { versions, photo: null };
  return { versions, photo: photo && orderImageUrl(order.receipt, photo, "editor") };
}

interface Bought {
  variant: string | null;
  listing_image_url?: string | null;
}

/** The pictures that could stand for what was bought, best first: its listing's mockup in the
 * colour bought, then Etsy's own picture, then the listing's cover. */
export function itemPictures(
  listing: ListingDetail | undefined,
  { variant, listing_image_url: etsyImage }: Bought,
  size: "tile" | "editor",
): string[] {
  if (!listing) return etsyImage ? [etsyImage] : [];
  const choices = (variant ?? "").split(" · ").map((choice) =>
    choice
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, ""),
  );
  const matching = listing.media.filter(
    (entry): entry is TemplateMediaEntry =>
      isMockup(entry) && entry.colour != null && choices.includes(entry.colour),
  );
  const swatch = matching.find((entry) => entry.template === listing.etsy.variation_images);
  const cover = listing.media.find((entry) => mediaKind(entry) === "image");
  const picture = (entry: MediaEntry) => galleryPicture(listing, entry, { size, layers: false });
  return [
    swatch && picture(swatch),
    ...matching.map(picture),
    etsyImage,
    cover && picture(cover),
  ].filter((url): url is string => Boolean(url));
}

/** The listings a regular order's pictures come from. */
export const picturedListings = (page: OrderPage): string[] =>
  isCustomOrder(page) ? [] : page.follow_up.items.flatMap(({ listing }) => listing ?? []);

/** Every picture an order's page shows large, at the address it shows it. `listings` are those
 * `picturedListings` names, by name. */
export function mainPictures(
  page: OrderPage,
  listings: ReadonlyMap<string, ListingDetail | undefined>,
): string[] {
  if (!isCustomOrder(page))
    return page.follow_up.items.flatMap((item) =>
      itemPictures(listings.get(item.listing ?? ""), item, "editor").slice(0, 1),
    );
  const { versions, photo } = designShown(page);
  if (choosing(page)) return versions.map(({ mockup, design }) => mockup ?? design);
  return [...versions.flatMap(({ design, mockup }) => [mockup, design]), photo].filter(
    (url): url is string => Boolean(url),
  );
}

/** A proof's two pictures at the addresses the page already shows them, not the full-size files
 * the buyer gets; none for a version the order no longer has. */
export function proofPictures(page: OrderPage, version: string | null) {
  if (!isCustomOrder(page)) return null;
  const { order } = page.custom;
  const of = order.versions.find(({ id }) => id === version);
  return of
    ? {
        design: versionFile(order, of, choosing(page) ? "thumbnail" : "editor"),
        mockup: mockupOf(page, of),
      }
    : null;
}

/** The small designs beside the versions to pick from. */
export function smallPictures(page: OrderPage): string[] {
  if (!isCustomOrder(page) || !choosing(page)) return [];
  return designShown(page).versions.map(({ thumbnail }) => thumbnail);
}
