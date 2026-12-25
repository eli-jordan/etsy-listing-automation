import type { ReviewImage, ReviewListing } from "../../api/batches";
import { mediaKind } from "../../media";

export interface Arranged {
  /** What buyers see first: Etsy shows a video after the first image. */
  first: ReviewImage | undefined;
  photos: ReviewImage[];
  colours: ReviewImage[];
  shared: ReviewImage[];
  /** All of them in the order they are on the page, which is the arrow keys' order. */
  shown: ReviewImage[];
}

/** One image over the page, on either layout. */
export interface LargeProps {
  listing: ReviewListing;
  image: ReviewImage;
  /** The batch's listings, all of which have a shared image. */
  count: number;
  zoomed: boolean;
  onZoom: () => void;
  onLook: (id: string) => void;
  onFlag: (id: string) => void;
  onClose: () => void;
}

/** Whether it plays. Its `kind` doesn't say so of a file every listing has, which is `shared`. */
export const isVideo = ({ entry }: ReviewImage) => mediaKind(entry) === "video";

/** A listing's gallery by what there is to check in it. */
export function arranged({ images }: Pick<ReviewListing, "images">): Arranged {
  const of = (...kinds: string[]) => images.filter((image) => kinds.includes(image.kind));
  const photos = of("photo", "video");
  const colours = of("colour");
  const shared = of("shared");
  return {
    first: images.find((image) => !isVideo(image)) ?? images[0],
    photos,
    colours,
    shared,
    shown: [...photos, ...colours, ...shared],
  };
}

export const describe = ({ label, colour }: ReviewImage) =>
  colour === null ? label : `${label}, ${colour}`;

/** What an image is called on it. A listing's colours are one photo, so the colour is enough. */
export function called(image: ReviewImage, first: ReviewImage | undefined): string {
  if (image.id === first?.id)
    return image.colour === null ? "First image" : `First image, ${image.colour}`;
  return image.kind === "colour" ? (image.colour ?? image.label) : describe(image);
}
