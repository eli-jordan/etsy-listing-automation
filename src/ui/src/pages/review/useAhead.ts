import { useQueries } from "@tanstack/react-query";
import type { ReviewImage, ReviewListing } from "../../api/batches";
import { useAllLoaded } from "../../hooks/useAllLoaded";
import { useHeldPictures } from "../../hooks/useHeldPictures";
import { galleryPicture } from "../../media";
import { queryClient } from "../../shell/query";
import { useHeldStills } from "./heldStills";
import { arranged } from "./images";
import { nextWaiting } from "./reviewRules";
import { addressNow, sceneCheckQuery } from "./sceneCheck";

/** Up to three walls: a tile is about 0.5 MB decoded, so with four large pictures about 35 MB. */
const MOST_WALL = 44;
/** Two, as elsewhere, are too few for three walls on a slow link in the time a listing is looked
 * at. The server draws a review's pictures ahead by itself, so more of them hardly hold it up. */
const WALL_AT_ONCE = 4;
/** Etsy's most on a listing. */
const MOST_IMAGES = 20;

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

/** Where the seller can go in one press from the listing at `at`, the likeliest first: the next one
 * that waits, and the ones beside it, round the ends. `isFew`: only the next one that waits. */
function near(listings: readonly ReviewListing[], at: number, isFew: boolean) {
  const from = (by: number) => listings.at((at + by) % listings.length);
  const next = nextWaiting(listings, at);
  const presses = new Set(isFew ? [next] : [next, from(1), from(-1)]);
  const beside = new Set(isFew ? [next] : [next, from(1), from(2), from(-1)]);
  const others = (some: Set<ReviewListing | undefined>) =>
    [...some].flatMap((each) => (each && each !== listings[at] ? each : []));
  return { presses: others(presses), beside: others(beside) };
}

/** Has what the seller is likely to want next ready, once `listing`, the one at `at`, has loaded:
 * the first images of those near it, then the walls and the clips of those one press away, and then
 * `listing`'s other images at the size they have at the left. Answers whether the others are ready,
 * so larger pictures of `listing` may be asked for. */
export function useAhead(
  listing: ReviewListing,
  listings: readonly ReviewListing[],
  at: number,
  /** For a phone, whose memory and connection are smaller: the next one that waits, and none of
   * `listing`'s own. */
  isFew = false,
): boolean {
  const { presses, beside } = near(listings, at, isFew);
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
  const ready = useHeldPictures(firstsReady ? presses.flatMap(wallOf) : null, {
    most: MOST_WALL,
    atOnce: WALL_AT_ONCE,
  });
  useHeldStills(firstsReady ? [listing, ...presses].flatMap(clipsOf) : null);
  const { first, shown } = arranged(listing);
  const others = shown.filter((image) => image !== first);
  useHeldPictures(ready && !isFew ? largeOf(listing, others) : [], {
    most: MOST_IMAGES,
    decoded: false,
  });
  return ready;
}
