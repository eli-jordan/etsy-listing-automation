import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import type { ReviewImage, ReviewListing } from "../../../api/batches";
import { galleryPicture } from "../../../media";
import { describe } from "../images";
import { useOnBoard } from "../pictureBoard";
import { hasFlag } from "../reviewRules";
import { ClipStill } from "./ClipStill";
import { CornerFlag } from "./Flag";
import { Trouble } from "./Trouble";
import { usePicture } from "./usePicture";

const CHIP =
  "pointer-events-none absolute top-[7px] left-[7px] rounded-pill px-[9px] py-[3px] text-xs leading-[1.35] whitespace-nowrap";
const CREAM = "bg-[rgb(255_254_251/92%)]";
const NOW =
  "[outline:3px_solid_var(--color-accent)] [outline-offset:-1px] after:[box-shadow:inset_0_0_0_4px_var(--color-neutral-100)]";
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
  onLook,
  onFlag,
}: {
  listing: ReviewListing;
  image: ReviewImage;
  /** The listing's first image: a photo says so on it, a colour after its name. */
  isFirst: boolean;
  /** It is the one at the left. */
  now: boolean;
  onLook: (id: string) => void;
  onFlag: (id: string) => void;
}) {
  const picture = usePicture(galleryPicture(listing, image.entry, { size: "tile" }));
  const watch = useOnBoard(image.id, picture);
  const isVideo = image.kind === "video";
  const isFlagged = hasFlag(listing, image.id);
  const isPhoto = image.kind === "photo";
  return (
    <span className="group relative block">
      <button
        type="button"
        aria-label={`Look at ${describe(image)}`}
        aria-current={now ? "true" : undefined}
        onClick={() => onLook(image.id)}
        className={`relative block aspect-square w-full cursor-pointer overflow-hidden rounded-[8px] border-0 bg-surface p-0 font-body text-text after:absolute after:inset-0 after:rounded-[8px] after:content-[''] [&>img]:block [&>img]:size-full [&>img]:object-cover ${edgeOf(now, isFlagged)}`}
      >
        {isVideo ? (
          <ClipStill
            key={picture.key}
            url={picture.src}
            place={image.id}
            onError={picture.onError}
          />
        ) : (
          <img
            key={picture.key}
            ref={watch}
            src={picture.src}
            alt=""
            draggable={false}
            decoding="sync"
            onError={picture.onError}
            className={picture.failed ? "invisible" : ""}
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
      </button>
      <CornerFlag
        on={isFlagged}
        name={describe(image)}
        onFlag={now ? null : () => onFlag(image.id)}
      />
      <Trouble picture={picture} name={describe(image)} small />
    </span>
  );
}
