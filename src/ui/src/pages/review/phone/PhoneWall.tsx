import type { ReviewImage, ReviewListing } from "../../../api/batches";
import { plural } from "../../../plural";
import type { Arranged } from "../images";
import { Tile } from "../parts/Tile";
import type { Near } from "../printZoom";
import { PLACE, WALL } from "./useWalk";
import { ZoomIcon } from "../parts/ZoomIcon";

/** A tile's width in CSS pixels, from its row's share of the column. */
const sideOf = (across: number, gap: number) =>
  (Math.min(window.innerWidth, 600) - 32 - (across - 1) * gap) / across;

/** A photo is seen whole until its print is brought close. A colour starts half way in: it is the
 * first image in another colour, with the print in the same place. */
function nearOf({ kind }: ReviewImage, zoomed: boolean): Near | null {
  if (zoomed) return "close";
  return kind === "colour" ? "half" : null;
}

/** Every image of the listing on a phone, but those that all listings share. */
export function PhoneWall({
  listing,
  images: { first, photos, colours },
  zoomed,
  sharpen,
  onZoom,
  onLarge,
}: {
  listing: ReviewListing;
  images: Arranged;
  zoomed: boolean;
  /** The tiles may ask for larger pictures. */
  sharpen: boolean;
  /** None when no image has a known print. */
  onZoom: (() => void) | null;
  onLarge: (id: string) => void;
}) {
  const tile = (image: ReviewImage) => (
    <div {...{ [PLACE]: image.id }}>
      <Tile
        listing={listing}
        image={image}
        isFirst={image === first}
        now={false}
        side={image.kind === "colour" ? sideOf(4, 13) : sideOf(3, 6)}
        near={nearOf(image, zoomed)}
        sharpen={sharpen}
        onLook={onLarge}
        onFlag={null}
      />
    </div>
  );
  return (
    <section
      aria-label="Images"
      {...{ [WALL]: true }}
      className="min-h-[100cqh] px-[16px] pt-[3px] pb-[6px]"
    >
      <div className="grid grid-cols-3 gap-[6px]">
        {photos.map((image) => (
          <div key={image.id}>{tile(image)}</div>
        ))}
      </div>
      <div className="flex min-h-[44px] items-center justify-between gap-[16px]">
        {colours.length > 0 && (
          <h2 className="m-0 tracking-normal [font:600_var(--text-md)/1.3_var(--font-body)]">
            {plural(colours.length, "colour")}
          </h2>
        )}
        {onZoom && (
          <button
            type="button"
            onClick={onZoom}
            className={`-mr-[10px] ml-auto inline-flex min-h-[44px] cursor-pointer items-center gap-[6px] rounded-pill border-0 px-[10px] whitespace-nowrap [font:600_var(--text-md)/1.4_var(--font-body)] ${zoomed ? "text-text [background:var(--color-neutral-200)]" : "bg-transparent text-ink-muted"}`}
          >
            <ZoomIcon zoomed={zoomed} />
            {zoomed ? "Show whole shirts" : "Zoom all prints"}
          </button>
        )}
      </div>
      <div className="grid grid-cols-4 items-start gap-x-[13px] gap-y-[9px]">
        {colours.map((image) => (
          <figure key={image.id} className="m-0 min-w-0">
            {tile(image)}
            <figcaption className="truncate pt-[1px] text-xs leading-[14px] text-text">
              {image.colour ?? image.label}
              {image === first && <b>, first</b>}
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
