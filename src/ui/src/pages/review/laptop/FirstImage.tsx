import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { ArrowsOutIcon } from "@phosphor-icons/react/dist/csr/ArrowsOut";
import { ArrowUUpLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowUUpLeft";
import type { ReviewImage, ReviewListing } from "../../../api/batches";
import { called, describe } from "../images";
import { RING_IN_PHOTO, RING_ON_PHOTO } from "../parts/buttons";
import { Changed } from "../parts/Changed";
import { ImageTools, PILL, PLAIN } from "../parts/ImageTools";
import { Key } from "../parts/Key";
import { LookedAt } from "../parts/LookedAt";
import { hasChanged } from "../reviewRules";

const NAME = `${PILL} ${PLAIN} min-w-0`;
const WHOLE = `inset-0 cursor-zoom-in rounded-[10px] ${RING_IN_PHOTO}`;
const ROUND = `${PLAIN} ${RING_ON_PHOTO} grid size-[34px] cursor-pointer place-items-center rounded-[50%] border-0 p-0 text-[14px] [box-shadow:0_1px_3px_rgb(32_30_29/14%)] hover:text-accent-600`;

/** The large image at the left, with its name and the way back to the first one at its top, and
 * the arrows at its foot. Nothing covers its middle, where the print is. */
export function FirstImage({
  listing,
  image,
  first,
  zoomed,
  side,
  covered,
  onLarge,
  onFirst,
  onStep,
  onFlag,
}: {
  listing: ReviewListing;
  image: ReviewImage;
  first: ReviewImage | undefined;
  zoomed: boolean;
  /** Its place's width in CSS pixels. */
  side: number;
  /** It is open large over the page. */
  covered: boolean;
  onLarge: () => void;
  onFirst: () => void;
  /** None for a listing with one image. */
  onStep: ((by: 1 | -1) => void) | null;
  onFlag: (id: string) => void;
}) {
  const name = called(image, first);
  const isFirst = image.id === first?.id;
  return (
    <div
      role="group"
      aria-label="The image"
      className="group/picture relative mb-[12px] aspect-square w-(--picture) overflow-hidden rounded-[10px] bg-surface"
    >
      <LookedAt
        key={`${listing.row} ${image.id}`}
        listing={listing}
        image={image}
        isFirst={isFirst}
        zoomed={zoomed}
        side={side}
        covered={covered}
      />
      {/* One button whatever the image is, so it is still there to get the focus back. */}
      <button
        type="button"
        aria-label={`${describe(image)}, larger`}
        onClick={onLarge}
        className={`group/larger absolute border-0 bg-transparent p-0 ${image.kind === "video" ? "right-[12px] bottom-[82px] cursor-pointer rounded-pill" : WHOLE}`}
      >
        <span
          className={`${PLAIN} inline-flex items-center gap-[6px] rounded-pill px-[11px] py-[5px] opacity-0 [box-shadow:0_1px_3px_rgb(32_30_29/14%)] [font:600_var(--text-sm)/1.3_var(--font-body)] group-hover/picture:opacity-100 group-focus-visible/larger:opacity-100 ${image.kind === "video" ? "" : "absolute right-[12px] bottom-[12px]"}`}
        >
          <ArrowsOutIcon weight="bold" aria-hidden="true" /> Larger <Key>Space</Key>
        </span>
      </button>
      <div className="absolute inset-[12px_12px_auto] flex items-start justify-between gap-[10px]">
        {isFirst ? (
          <span className={NAME}>
            <span className="truncate">{name}</span>
          </span>
        ) : (
          <button
            type="button"
            aria-label={`${name}. Back to the first image`}
            onClick={onFirst}
            className={`group ${NAME} cursor-pointer hover:text-accent-600`}
          >
            <ArrowUUpLeftIcon
              weight="bold"
              className="flex-none text-[13px] text-ink-muted"
              aria-hidden="true"
            />
            <span className="truncate group-hover:hidden group-focus-visible:hidden">{name}</span>
            <span className="hidden group-hover:inline group-focus-visible:inline">
              Back to the first image <Key>Esc</Key>
            </span>
          </button>
        )}
        <ImageTools listing={listing} image={image} onFlag={onFlag} />
      </div>
      {hasChanged(listing, image.id) && (
        <Changed
          className={`${PILL} ${PLAIN} pointer-events-none absolute top-[48px] left-[12px]`}
        />
      )}
      {onStep && (
        <div className="absolute bottom-[10px] left-[10px] flex gap-[6px]">
          <button
            type="button"
            aria-label="Previous image"
            title="Previous image (←)"
            onClick={() => onStep(-1)}
            className={ROUND}
          >
            <ArrowLeftIcon weight="bold" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Next image"
            title="Next image (→)"
            onClick={() => onStep(1)}
            className={ROUND}
          >
            <ArrowRightIcon weight="bold" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
