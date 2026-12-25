import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import type { ReviewImage, ReviewListing } from "../../../api/batches";
import { galleryPicture } from "../../../media";
import { plural } from "../../../plural";
import { type Arranged, isVideo } from "../images";
import { ClipStill } from "../parts/ClipStill";
import { Key } from "../parts/Key";
import { Tile } from "../parts/Tile";
import { usePicture } from "../parts/usePicture";
import type { Wall } from "../useWall";
import { ZoomIcon } from "../parts/ZoomIcon";

/** An image every listing of the batch has: there is nothing to check in it on each. */
function SharedLink({
  listing,
  image,
  onLarge,
}: {
  listing: ReviewListing;
  image: ReviewImage;
  onLarge: (id: string) => void;
}) {
  const picture = usePicture(galleryPicture(listing, image.entry, { size: "tile" }));
  return (
    <button
      type="button"
      title={`${image.label}, the same on every listing`}
      onClick={() => onLarge(image.id)}
      className="mb-[-4px] inline-flex min-w-0 cursor-pointer items-center gap-[6px] border-0 bg-transparent p-0 whitespace-nowrap text-ink-muted [font:600_var(--text-sm)/1.4_var(--font-body)] hover:text-accent-700"
    >
      {!picture.failed && (
        <span className="relative block size-[24px] flex-none overflow-hidden rounded-[4px] [box-shadow:0_0_0_1px_rgb(32_30_29/14%)] [&_svg]:text-[12px]">
          {isVideo(image) ? (
            <>
              <ClipStill
                key={picture.key}
                url={picture.src}
                place={null}
                onError={picture.onError}
              />
              <PlayIcon
                weight="fill"
                className="absolute inset-0 m-auto text-[#fff] [filter:drop-shadow(0_0_2px_rgb(32_30_29/70%))]"
                aria-hidden="true"
              />
            </>
          ) : (
            <img
              key={picture.key}
              src={picture.src}
              alt=""
              decoding="sync"
              onError={picture.onError}
              className="block size-full object-cover"
            />
          )}
        </span>
      )}
      <span className="truncate">{image.label}</span>
    </button>
  );
}

/** Its words say what a press does, so it isn't a toggle with a state of its own. */
function ZoomAll({ zoomed, onZoom }: { zoomed: boolean; onZoom: () => void }) {
  return (
    <button
      type="button"
      onClick={onZoom}
      className={`-mr-[6px] mb-[-4px] ml-auto inline-flex flex-none cursor-pointer items-center gap-[6px] rounded-pill border-0 py-[3px] pr-[6px] pl-[11px] whitespace-nowrap [font:600_var(--text-sm)/1.4_var(--font-body)] hover:text-text hover:[background:var(--color-neutral-200)] ${zoomed ? "text-text [background:var(--color-neutral-200)]" : "bg-transparent text-ink-muted"}`}
    >
      <ZoomIcon zoomed={zoomed} />
      {zoomed ? "Show whole shirts" : "Zoom all prints"}
      <Key className="min-w-[21px] bg-ink-8 px-[6px] py-[4px]">Z</Key>
    </button>
  );
}

/** Every image of the listing: the photos, then its colours, with what all listings share between
 * them. A single image is the one at the left, so there is nothing here for it. */
export function ImageWall({
  listing,
  images: { first, photos, colours, shared, shown },
  now,
  sizes,
  zoomed,
  sharpen,
  onZoom,
  onLook,
  onLarge,
  onFlag,
}: {
  listing: ReviewListing;
  images: Arranged;
  now: ReviewImage | undefined;
  sizes: Pick<Wall, "photo" | "colour">;
  zoomed: boolean;
  /** The tiles may ask for larger pictures. */
  sharpen: boolean;
  /** None when no image has a known print. */
  onZoom: (() => void) | null;
  onLook: (id: string) => void;
  onLarge: (id: string) => void;
  onFlag: (id: string) => void;
}) {
  const tile = (image: ReviewImage) => (
    <Tile
      listing={listing}
      image={image}
      isFirst={image === first}
      now={image === now}
      side={image.kind === "colour" ? sizes.colour : sizes.photo}
      near={zoomed ? "close" : null}
      sharpen={sharpen}
      onLook={onLook}
      onFlag={onFlag}
    />
  );
  const empty = shown.length < 2;
  return (
    <section aria-label="Images" className="min-h-0">
      {!empty && (
        <>
          <div className="grid grid-cols-[repeat(var(--photos-across),1fr)] gap-(--gap)">
            {photos.map((image) => (
              <div key={image.id}>{tile(image)}</div>
            ))}
          </div>
          <div className="flex h-[44px] items-end gap-[18px] pb-[10px]">
            {colours.length > 0 && (
              <h2 className="m-0 flex-none tracking-normal [font:600_var(--text-md)/1.3_var(--font-body)]">
                {plural(colours.length, "colour")}
              </h2>
            )}
            {shared.map((image) => (
              <SharedLink key={image.id} listing={listing} image={image} onLarge={onLarge} />
            ))}
            {onZoom && <ZoomAll zoomed={zoomed} onZoom={onZoom} />}
          </div>
          <div className="grid grid-cols-[repeat(var(--colours-across),1fr)] gap-(--gap)">
            {colours.map((image) => (
              <figure key={image.id} className="m-0 h-[calc(var(--colour)+var(--name))]">
                {tile(image)}
                <figcaption className="overflow-hidden pt-[3px] text-xs leading-[1.4] text-ellipsis whitespace-nowrap text-text min-[1700px]:leading-[17px]">
                  {image.colour ?? image.label}
                  {image === first && <b>, first</b>}
                </figcaption>
              </figure>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
