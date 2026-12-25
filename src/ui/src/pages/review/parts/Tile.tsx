import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import type { ReviewImage, ReviewListing } from "../../../api/batches";
import { galleryPicture, type PictureSize } from "../../../media";
import { describe } from "../images";
import { useOnBoard } from "../pictureBoard";
import type { Near } from "../printZoom";
import { hasChanged, hasFlag } from "../reviewRules";
import { ClipStill } from "./ClipStill";
import { CornerFlag } from "./Flag";
import { GrowingPicture } from "./GrowingPicture";
import { Trouble } from "./Trouble";
import { usePicture } from "./usePicture";

const CHIP =
  "pointer-events-none absolute top-[7px] left-[7px] rounded-pill px-[9px] py-[3px] text-xs leading-[1.35] whitespace-nowrap";
const CREAM = "bg-[rgb(255_254_251/92%)]";
/** Its ring is there without the focus, which gives it another colour. */
const NOW =
  "[outline:3px_solid_var(--color-accent)] [outline-offset:-1px] focus-visible:[outline-color:var(--color-text)] after:[box-shadow:inset_0_0_0_4px_var(--color-neutral-100)]";
const POINTED = "group-hover:after:[box-shadow:inset_0_0_0_2px_var(--color-accent-400)]";
const FLAGGED = "after:[box-shadow:inset_0_0_0_3px_var(--color-warning)]";

function edgeOf(now: boolean, isFlagged: boolean): string {
  if (now) return NOW;
  return isFlagged ? FLAGGED : POINTED;
}

/** One image of the wall, which a press puts at the left. Its flag is beside the button, since one
 * button can't hold another. */
export function Tile({
  listing,
  image,
  isFirst,
  now,
  side,
  near,
  sharpen,
  onLook,
  onFlag,
}: {
  listing: ReviewListing;
  image: ReviewImage;
  /** The listing's first image: a photo says so on it, a colour after its name. */
  isFirst: boolean;
  /** It is the one at the left. */
  now: boolean;
  /** Its width in CSS pixels. */
  side: number;
  /** How near its print is brought, or `null` for the whole image. */
  near: Near | null;
  /** Larger pictures may be asked for. */
  sharpen: boolean;
  onLook: (id: string) => void;
  /** None where it is flagged when it is open large. */
  onFlag: ((id: string) => void) | null;
}) {
  const url = (size: PictureSize) => galleryPicture(listing, image.entry, { size });
  const picture = usePicture(url("tile"));
  const watch = useOnBoard(image.id, picture);
  const isVideo = image.kind === "video";
  const isFlagged = hasFlag(listing, image.id);
  const isChanged = hasChanged(listing, image.id);
  const isPhoto = image.kind === "photo";
  // Its flag is a button only where it can be pressed, and a sign elsewhere.
  const canPress = onFlag !== null && !now;
  const says = [describe(image), isFlagged && !canPress && "flagged", isChanged && "changed"]
    .filter(Boolean)
    .join(", ");
  return (
    <span className="group relative block">
      <button
        type="button"
        aria-label={`Look at ${says}`}
        aria-current={now ? "true" : undefined}
        onClick={() => onLook(image.id)}
        className={`relative block aspect-square w-full cursor-pointer overflow-hidden rounded-[8px] border-0 bg-surface p-0 font-body text-text after:absolute after:inset-0 after:rounded-[8px] after:content-[''] ${edgeOf(now, isFlagged)}`}
      >
        {isVideo ? (
          <ClipStill
            key={picture.key}
            url={picture.src}
            place={image.id}
            onError={picture.onError}
          />
        ) : (
          <GrowingPicture
            picture={picture}
            watch={watch}
            alt=""
            fit="cover"
            print={near && image.print}
            near={near ?? "close"}
            larger={near === "close" && sharpen ? { url: url("editor"), from: "tile", side } : null}
          />
        )}
        {isVideo && (
          <span
            className={`${CHIP} inline-flex items-center gap-[5px] bg-[rgb(32_30_29/74%)] font-semibold text-[#fff]`}
          >
            <PlayIcon weight="fill" aria-hidden="true" /> Video
          </span>
        )}
        {isPhoto && isFirst && <span className={`${CHIP} ${CREAM}`}>First</span>}
        {isPhoto && !isFirst && !now && image.colour !== null && (
          <span className={`${CHIP} ${CREAM} opacity-0 group-hover:opacity-100`}>
            {image.colour}
          </span>
        )}
        {isChanged && (
          <span
            className={`${CHIP} ${CREAM} top-auto bottom-[7px] inline-flex items-center gap-[4px] font-semibold`}
          >
            <CheckIcon weight="bold" className="text-accent-2-700" aria-hidden="true" /> Changed
          </span>
        )}
      </button>
      <CornerFlag
        on={isFlagged}
        name={describe(image)}
        onFlag={canPress ? () => onFlag(image.id) : null}
      />
      <Trouble picture={picture} name={describe(image)} small />
    </span>
  );
}
