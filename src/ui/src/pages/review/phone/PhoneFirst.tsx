import type { ReviewImage, ReviewListing } from "../../../api/batches";
import { called, describe, isVideo } from "../images";
import { RING_IN_PHOTO } from "../parts/buttons";
import { Changed } from "../parts/Changed";
import { ImageTools, PLAIN } from "../parts/ImageTools";
import { LookedAt } from "../parts/LookedAt";
import { FIRST } from "../pictureBoard";
import { hasChanged } from "../reviewRules";
import { PILL } from "./look";
import { PLACE } from "./useWalk";

/** The first image, from edge to edge, and in a wide window never higher than what is left of it. In
 * a high one it keeps its size, so nothing moves as the keyboard comes. */
export function PhoneFirst({
  listing,
  image,
  zoomed,
  covered,
  onLarge,
  onFlag,
}: {
  listing: ReviewListing;
  image: ReviewImage;
  zoomed: boolean;
  /** It is open large over the page. */
  covered: boolean;
  onLarge: () => void;
  onFlag: (id: string) => void;
}) {
  return (
    <div
      role="group"
      aria-label="The image"
      {...{ [PLACE]: FIRST }}
      className="relative aspect-square overflow-hidden bg-surface landscape:aspect-auto landscape:h-[min(100cqw,100cqh)]"
    >
      <LookedAt
        key={`${listing.row} ${image.id}`}
        listing={listing}
        image={image}
        isFirst
        zoomed={zoomed}
        side={Math.min(window.innerWidth, 600)}
        covered={covered}
      />
      {/* A clip is first only when there is nothing else, and has its own controls there. */}
      {!isVideo(image) && (
        <button
          type="button"
          aria-label={`${describe(image)}, larger`}
          onClick={onLarge}
          className={`absolute inset-0 border-0 bg-transparent p-0 ${RING_IN_PHOTO}`}
        />
      )}
      <div className="pointer-events-none absolute inset-[12px_12px_auto] flex items-start justify-between gap-[10px] [&>*]:pointer-events-auto">
        <span className={`${PILL} ${PLAIN} pointer-events-none! min-w-0`}>
          <span className="truncate">{called(image, image)}</span>
        </span>
        <ImageTools listing={listing} image={image} onFlag={onFlag} pill={PILL} />
      </div>
      {hasChanged(listing, image.id) && (
        <Changed
          className={`${PILL} ${PLAIN} pointer-events-none absolute top-[62px] left-[12px]`}
        />
      )}
    </div>
  );
}
