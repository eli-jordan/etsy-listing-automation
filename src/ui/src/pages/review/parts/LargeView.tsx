import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { MagnifyingGlassMinusIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlassMinus";
import { MagnifyingGlassPlusIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlassPlus";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { type CSSProperties, useRef, useState } from "react";
import type { ReviewImage, ReviewListing } from "../../../api/batches";
import { words } from "../../../words";
import { arranged, called, describe } from "../images";
import { canFlag, hasChanged } from "../reviewRules";
import { useCover } from "../useCover";
import { useKeys } from "../useKeys";
import { Changed } from "./Changed";
import { ImageTools } from "./ImageTools";
import { Key } from "./Key";
import { LookedAt } from "./LookedAt";
import { Rail } from "./Rail";

const VIEW =
  "inline-flex min-h-[38px] cursor-pointer items-center gap-[7px] rounded-pill border-0 bg-transparent px-[10px] py-[5px] text-text [font:600_var(--text-md)/1.4_var(--font-body)] hover:[background:var(--color-neutral-200)]";
const GO =
  "grid size-[44px] flex-none cursor-pointer place-items-center rounded-[50%] border-0 p-0 text-[18px] text-text [background:var(--color-neutral-100)] [box-shadow:var(--shadow-sm)] hover:text-accent-600";

/** The image in its own shape, as large as the row and the column beside it leave room for. */
function Stage({
  listing,
  image,
  zoomed,
}: {
  listing: ReviewListing;
  image: ReviewImage;
  zoomed: boolean;
}) {
  const [shape, setShape] = useState(1);
  return (
    <div
      style={{ "--shape": shape } as CSSProperties}
      className="[aspect-ratio:var(--shape)] w-[min(100cqh*var(--shape),100cqw-234px)] flex-none overflow-hidden rounded-[12px] bg-surface"
    >
      <LookedAt
        listing={listing}
        image={image}
        zoomed={zoomed}
        // Never less than it is, which is all that choosing a picture's size needs.
        side={Math.min(window.innerHeight * Math.max(shape, 1), window.innerWidth)}
        large
        onShape={setShape}
      />
    </div>
  );
}

/** One image of a listing over everything else, with all of them in a row to go through. It has its
 * own keys, so the page under it has to have none meanwhile. */
export function LargeView({
  listing,
  image,
  count,
  zoomed,
  onZoom,
  onLook,
  onFlag,
  onClose,
}: {
  listing: ReviewListing;
  image: ReviewImage;
  /** The batch's listings, all of which have a shared image. */
  count: number;
  zoomed: boolean;
  onZoom: () => void;
  onLook: (id: string) => void;
  onFlag: (id: string) => void;
  onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useCover(panel, onClose);
  const images = arranged(listing);
  const { first, shown } = images;
  const at = shown.findIndex(({ id }) => id === image.id);
  const step = (by: 1 | -1) => {
    const next = shown[(at + by + shown.length) % shown.length];
    if (next) onLook(next.id);
  };
  useKeys({
    " ": onClose,
    Enter: onClose,
    ArrowLeft: () => step(-1),
    ArrowRight: () => step(1),
    ...(canFlag(image) && { f: () => onFlag(image.id) }),
    ...(image.print && { z: onZoom }),
  });
  return (
    <div
      ref={panel}
      role="dialog"
      aria-modal="true"
      aria-label={describe(image)}
      tabIndex={-1}
      className="fixed inset-0 z-6 grid grid-rows-[minmax(0,1fr)_auto] gap-[12px] bg-bg px-[24px] pt-[16px] pb-[14px] [outline:none]"
    >
      <div className="grid min-h-0 place-items-center [container-type:size]">
        <div className="flex gap-[22px]">
          <Stage
            key={`${listing.row} ${image.id}`}
            listing={listing}
            image={image}
            zoomed={zoomed}
          />
          <div className="grid w-[212px] flex-none content-start justify-items-start gap-[14px] pt-[58px]">
            <p role="status" className="m-0 text-md leading-[1.4] text-ink-muted">
              {image.kind === "shared" && count > 1
                ? `The same on all ${count} listings`
                : `${words(listing.name)}, ${at + 1} of ${shown.length}`}
              <b className="block text-text [font:600_var(--text-lg)/1.2_var(--font-heading)]">
                {called(image, first)}
              </b>
            </p>
            <ImageTools listing={listing} image={image} onFlag={onFlag} />
            {hasChanged(listing, image.id) && <Changed className="text-md font-semibold" />}
          </div>
        </div>
      </div>
      <div className="flex min-w-0 items-center justify-center gap-[16px]">
        <button
          type="button"
          aria-label="Previous image"
          title="Previous image (←)"
          onClick={() => step(-1)}
          className={GO}
        >
          <ArrowLeftIcon weight="bold" aria-hidden="true" />
        </button>
        <Rail listing={listing} images={images} now={image} onLook={onLook} />
        <button
          type="button"
          aria-label="Next image"
          title="Next image (→)"
          onClick={() => step(1)}
          className={GO}
        >
          <ArrowRightIcon weight="bold" aria-hidden="true" />
        </button>
      </div>
      <div className="absolute top-[14px] right-[18px] flex gap-[2px]">
        {image.print && (
          <button
            type="button"
            onClick={onZoom}
            className={`${VIEW} ${zoomed ? "[background:var(--color-neutral-200)]" : ""}`}
          >
            {zoomed ? (
              <MagnifyingGlassMinusIcon weight="bold" aria-hidden="true" />
            ) : (
              <MagnifyingGlassPlusIcon weight="bold" aria-hidden="true" />
            )}
            {zoomed ? "Whole" : "Zoom"} <Key>Z</Key>
          </button>
        )}
        <button type="button" onClick={onClose} className={VIEW}>
          <XIcon weight="bold" aria-hidden="true" /> Close <Key>Esc</Key>
        </button>
      </div>
    </div>
  );
}
