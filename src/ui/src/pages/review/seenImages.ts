import type { ReviewImage, ReviewListing } from "../../api/batches";
import { galleryPicture } from "../../media";
import { arranged } from "./images";

/** The images that have been on a phone's screen, by the address of their picture: one that is
 * changed is another picture, and has to be looked at again. The titles and leads too, by what they
 * say. */
export class SeenImages {
  private readonly pictures = new Set<string>();
  private readonly words = new Set<string>();

  private static keyOf(listing: ReviewListing, { entry }: ReviewImage) {
    return galleryPicture(listing, entry, { size: "tile" });
  }

  has(listing: ReviewListing, image: ReviewImage) {
    return this.pictures.has(SeenImages.keyOf(listing, image));
  }

  add(listing: ReviewListing, image: ReviewImage) {
    this.pictures.add(SeenImages.keyOf(listing, image));
  }

  private static wordsOf({ row, title, lead }: ReviewListing) {
    return JSON.stringify([row, title, lead]);
  }

  hasWords(listing: ReviewListing) {
    return this.words.has(SeenImages.wordsOf(listing));
  }

  addWords(listing: ReviewListing) {
    this.words.add(SeenImages.wordsOf(listing));
  }

  /** Whether each was seen that isn't the same on every listing, but for those that are `here`. */
  hasAll(listing: ReviewListing, here: readonly ReviewImage[]) {
    const { photos, colours } = arranged(listing);
    return [...photos, ...colours].every(
      (image) => here.includes(image) || this.has(listing, image),
    );
  }
}

let last = { batch: "", seen: new SeenImages() };

/** What was seen of a batch. It outlives the page, since *Edit* leads out of the review and back,
 * and goes when the review of another batch opens. */
export function seenIn(batch: string): SeenImages {
  if (last.batch !== batch) last = { batch, seen: new SeenImages() };
  return last.seen;
}
