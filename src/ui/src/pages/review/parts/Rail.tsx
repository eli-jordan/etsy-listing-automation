import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { FlagIcon } from "@phosphor-icons/react/dist/csr/Flag";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import type { ReviewImage, ReviewListing } from "../../../api/batches";
import { galleryPicture } from "../../../media";
import { type Arranged, describe } from "../images";
import { hasChanged, hasFlag } from "../reviewRules";
import { ClipStill } from "./ClipStill";
import { usePicture } from "./usePicture";

const NOW = "[outline:3px_solid_var(--color-accent)] [outline-offset:1px]";

const MARK =
  "absolute top-[4px] right-[4px] grid size-[20px] place-items-center rounded-[50%] text-[11px] [box-shadow:0_0_0_2px_var(--color-neutral-100)]";

function Thumb({ listing, image }: { listing: ReviewListing; image: ReviewImage }) {
  const picture = usePicture(galleryPicture(listing, image.entry, { size: "tile" }));
  if (picture.failed) return null;
  if (image.kind === "video")
    return (
      <>
        <ClipStill key={picture.key} url={picture.src} place={null} onError={picture.onError} />
        <PlayIcon
          weight="fill"
          className="absolute bottom-[5px] left-[5px] text-[#fff] [filter:drop-shadow(0_0_2px_rgb(32_30_29/70%))]"
          aria-hidden="true"
        />
      </>
    );
  return (
    <img
      key={picture.key}
      src={picture.src}
      alt=""
      draggable={false}
      decoding="sync"
      onError={picture.onError}
      className="block size-full object-cover"
    />
  );
}

/** Every image of the listing as one small row, in the wall's order, with room between its groups.
 * They get smaller when there are many. */
export function Rail({
  listing,
  images: { shown, colours, shared },
  now,
  onLook,
}: {
  listing: ReviewListing;
  images: Arranged;
  now: ReviewImage;
  onLook: (id: string) => void;
}) {
  const nameOf = (image: ReviewImage) =>
    [
      describe(image),
      image.kind === "video" && "video",
      hasFlag(listing, image.id) && "flagged",
      hasChanged(listing, image.id) && "changed",
    ]
      .filter(Boolean)
      .join(", ");
  return (
    <div
      role="group"
      aria-label="All images"
      className="flex min-w-0 flex-[0_1_auto] justify-center gap-[7px] p-[4px]"
    >
      {shown.map((image, at) => (
        <button
          key={image.id}
          type="button"
          aria-label={nameOf(image)}
          aria-current={image === now ? "true" : undefined}
          onClick={() => onLook(image.id)}
          className={`relative aspect-square w-[52px] min-w-0 flex-[0_1_52px] cursor-pointer border-0 bg-transparent p-0 ${at > 0 && (image === colours[0] || image === shared[0]) ? "ml-[14px]" : ""}`}
        >
          <span
            className={`block size-full overflow-hidden rounded-[6px] bg-surface ${image === now ? NOW : ""}`}
          >
            <Thumb listing={listing} image={image} />
          </span>
          {hasFlag(listing, image.id) && (
            <span className={`${MARK} text-warning-ink [background:var(--color-warning)]`}>
              <FlagIcon weight="fill" aria-hidden="true" />
            </span>
          )}
          {hasChanged(listing, image.id) && (
            <span className={`${MARK} text-accent-2-700 [background:var(--color-neutral-100)]`}>
              <CheckIcon weight="bold" aria-hidden="true" />
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
