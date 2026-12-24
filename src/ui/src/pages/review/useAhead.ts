import { useQueries } from "@tanstack/react-query";
import type { ReviewImage, ReviewListing } from "../../api/batches";
import { useAllLoaded } from "../../hooks/useAllLoaded";
import { useHeldPictures } from "../../hooks/useHeldPictures";
import { usePreloadedPictures } from "../../hooks/usePreloadedPictures";
import { galleryPicture } from "../../media";
import { queryClient } from "../../shell/query";
import { useHeldStills } from "./heldStills";
import { arranged } from "./images";
import { addressNow, sceneCheckQuery } from "./sceneCheck";

/** A wall or more: a tile is about 0.5 MB decoded, so with three large pictures about as much as
 * `MOST_HELD` large ones. */
const MOST_WALL = 29;

const isPicture = (image: ReviewImage) => image.kind !== "video";

const largeOf = (listing: ReviewListing, images: readonly (ReviewImage | undefined)[]) =>
  images.flatMap((image) =>
    image && isPicture(image) ? galleryPicture(listing, image.entry, { size: "editor" }) : [],
  );

const wallOf = (listing: ReviewListing) =>
  arranged(listing)
    .shown.filter(isPicture)
    .map((image) => galleryPicture(listing, image.entry, { size: "tile" }));

const clipsOf = (listing: ReviewListing) =>
  listing.images
    .filter((image) => image.kind === "video")
    .map((image) => galleryPicture(listing, image.entry));

/** Has what the seller is likely to want next ready, once `listing` itself has loaded: the first
 * images of those `beside` it, the likeliest first, then the walls and the clips of the first and
 * the last of them, and then `listing`'s other images at the size they have at the left. */
export function useAhead(listing: ReviewListing, beside: readonly ReviewListing[]): void {
  const loaded = useAllLoaded(listing.row);
  const firsts = beside.flatMap((each) => largeOf(each, [arranged(each).first]));
  const checks = useQueries(
    {
      queries: firsts.map((url) => ({ ...sceneCheckQuery(url, { ahead: true }), enabled: loaded })),
    },
    queryClient,
  );
  const checked = loaded && !checks.some((check) => check.isPending);
  // What was held for the listing before stays until this one has loaded: it may be loading it.
  const firstsReady = useHeldPictures(
    checked ? firsts.map((url, at) => addressNow(url, checks[at]?.data)) : null,
  );
  const nearest = [...new Set([beside[0], beside.at(-1)])].flatMap((each) => each ?? []);
  const ready = useHeldPictures(firstsReady ? nearest.flatMap(wallOf) : null, MOST_WALL);
  useHeldStills(firstsReady ? [listing, ...nearest].flatMap(clipsOf) : null);
  // Into the browser's cache only, and after the rest: there are up to twenty of them.
  const { first, shown } = arranged(listing);
  const others = shown.filter((image) => image !== first);
  usePreloadedPictures(ready ? largeOf(listing, others) : []);
}
