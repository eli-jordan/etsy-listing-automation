import type { ReviewImage, ReviewListing } from "../../../api/batches";
import { words } from "../../../words";
import { type Arranged, called } from "../images";

/** What an image that is open large is, and its place among the listing's. */
export function ImageName({
  listing,
  images: { first, shown },
  image,
  count,
  className,
}: {
  listing: ReviewListing;
  images: Arranged;
  image: ReviewImage;
  /** The batch's listings, all of which have a shared image. */
  count: number;
  className: string;
}) {
  return (
    <p role="status" className={`m-0 text-md leading-[1.4] text-ink-muted ${className}`}>
      {image.kind === "shared" && count > 1
        ? `The same on all ${count} listings`
        : `${words(listing.name)}, ${shown.indexOf(image) + 1} of ${shown.length}`}
      <b className="block text-text [font:600_var(--text-lg)/1.2_var(--font-heading)]">
        {called(image, first)}
      </b>
    </p>
  );
}
