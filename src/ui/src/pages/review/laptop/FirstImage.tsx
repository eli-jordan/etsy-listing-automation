import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { ArrowUUpLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowUUpLeft";
import type { ReviewImage, ReviewListing } from "../../../api/batches";
import { galleryPicture, type PictureSize } from "../../../media";
import { prefersReducedMotion } from "../../../phone/motion";
import { called, describe } from "../images";
import { FIRST, useOnBoard } from "../pictureBoard";
import { hasFlag } from "../reviewRules";
import { useSceneChecked } from "../sceneCheck";
import { Flag } from "../parts/Flag";
import { GrowingPicture } from "../parts/GrowingPicture";
import { Key } from "../parts/Key";
import { Trouble } from "../parts/Trouble";
import { usePicture } from "../parts/usePicture";

const FLOATS = "[box-shadow:0_1px_3px_rgb(32_30_29/14%)] border-0";
const PLAIN = "bg-[rgb(255_254_251/94%)] text-text";
const SHAPE = `${FLOATS} inline-flex min-h-[30px] items-center gap-[6px] rounded-pill px-[11px] py-[3px] whitespace-nowrap [font:600_var(--text-md)/1.3_var(--font-body)]`;
const PILL = `${SHAPE} ${PLAIN} min-w-0`;
const ROUND = `${FLOATS} ${PLAIN} grid size-[34px] cursor-pointer place-items-center rounded-[50%] p-0 text-[14px] hover:text-accent-600`;

/** The image being looked at, whole. A clip plays, muted. */
function Shown({
  listing,
  image,
  isFirst,
  zoomed,
  side,
}: {
  listing: ReviewListing;
  image: ReviewImage;
  isFirst: boolean;
  zoomed: boolean;
  side: number;
}) {
  const isVideo = image.kind === "video";
  const url = (size: PictureSize) => galleryPicture(listing, image.entry, { size });
  const now = useSceneChecked(url("editor"));
  const picture = usePicture(now(url("editor")));
  // What every listing has isn't what this one waits for.
  const place = isFirst ? FIRST : "left";
  // The first image is what the seller looks at first, so its small one on the wall won't do.
  const small = isFirst ? "" : image.id;
  const watch = useOnBoard(image.kind === "shared" ? null : place, picture, small);
  return (
    <>
      {isVideo ? (
        <video
          key={picture.key}
          ref={watch}
          src={picture.src}
          aria-label={describe(image)}
          autoPlay={!prefersReducedMotion()}
          controls
          muted
          loop
          playsInline
          onError={picture.onError}
        />
      ) : (
        <GrowingPicture
          picture={picture}
          watch={watch}
          alt={describe(image)}
          fit="contain"
          urgent
          standIn={url("tile")}
          print={zoomed ? image.print : null}
          larger={zoomed ? { url: now(url("full")), from: "editor", side } : null}
        />
      )}
      <Trouble picture={picture} name={describe(image)} />
    </>
  );
}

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
      className="relative mb-[12px] aspect-square w-(--picture) overflow-hidden rounded-[10px] bg-surface [&>video]:block [&>video]:size-full [&>video]:object-contain"
    >
      <Shown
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
