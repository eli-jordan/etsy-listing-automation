import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { ArrowUUpLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowUUpLeft";
import type { ReviewImage, ReviewListing } from "../../../api/batches";
import { called } from "../images";
import { hasFlag } from "../reviewRules";
import { Flag } from "../parts/Flag";
import { Key } from "../parts/Key";
import { LookedAt } from "../parts/LookedAt";

const FLOATS = "[box-shadow:0_1px_3px_rgb(32_30_29/14%)] border-0";
const PLAIN = "bg-[rgb(255_254_251/94%)] text-text";
const SHAPE = `${FLOATS} inline-flex min-h-[30px] items-center gap-[6px] rounded-pill px-[11px] py-[3px] whitespace-nowrap [font:600_var(--text-md)/1.3_var(--font-body)]`;
const PILL = `${SHAPE} ${PLAIN} min-w-0`;
const ROUND = `${FLOATS} ${PLAIN} grid size-[34px] cursor-pointer place-items-center rounded-[50%] p-0 text-[14px] hover:text-accent-600`;

/** The large image at the left, with its name and the way back to the first one at its top, and
 * the arrows at its foot. Nothing covers its middle, where the print is. */
export function FirstImage({
  listing,
  image,
  first,
  zoomed,
  side,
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
  onFirst: () => void;
  /** None for a listing with one image. */
  onStep: ((by: 1 | -1) => void) | null;
  /** None for an image every listing has. */
  onFlag: (() => void) | null;
}) {
  const name = called(image, first);
  const isFirst = image.id === first?.id;
  return (
    <div
      role="group"
      aria-label="The image"
      className="relative mb-[12px] aspect-square w-(--picture) overflow-hidden rounded-[10px] bg-surface"
    >
      <LookedAt
        key={`${listing.row} ${image.id}`}
        listing={listing}
        image={image}
        isFirst={isFirst}
        zoomed={zoomed}
        side={side}
      />
      <div className="absolute inset-[12px_12px_auto] flex items-start justify-between gap-[10px]">
        {isFirst ? (
          <span className={PILL}>
            <span className="truncate">{name}</span>
          </span>
        ) : (
          <button
            type="button"
            aria-label={`${name}. Back to the first image`}
            onClick={onFirst}
            className={`group ${PILL} cursor-pointer hover:text-accent-600`}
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
        {onFlag && (
          <Flag on={hasFlag(listing, image.id)} onFlag={onFlag} className={`${SHAPE} flex-none`} />
        )}
      </div>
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
