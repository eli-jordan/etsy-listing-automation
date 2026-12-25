import type { ReviewImage, ReviewListing } from "../../../api/batches";
import { galleryPicture } from "../../../media";
import { plural } from "../../../plural";
import type { Arranged } from "../images";
import { Tile } from "../parts/Tile";
import { usePicture } from "../parts/usePicture";

/** An image every listing of the batch has: there is nothing to check in it on each. */
function SharedLink({
  listing,
  image,
  onLook,
}: {
  listing: ReviewListing;
  image: ReviewImage;
  onLook: (id: string) => void;
}) {
  const picture = usePicture(galleryPicture(listing, image.entry, { size: "tile" }));
  return (
    <button
      type="button"
      title="The same on every listing"
      onClick={() => onLook(image.id)}
      className="mb-[-4px] inline-flex cursor-pointer items-center gap-[6px] border-0 bg-transparent p-0 whitespace-nowrap text-ink-muted [font:600_var(--text-sm)/1.4_var(--font-body)] hover:text-accent-700"
    >
      {!picture.failed && (
        <img
          key={picture.key}
          src={picture.src}
          alt=""
          decoding="sync"
          onError={picture.onError}
          className="size-[24px] rounded-[4px] object-cover [box-shadow:0_0_0_1px_rgb(32_30_29/14%)]"
        />
      )}
      {image.label}
    </button>
  );
}

/** Every image of the listing: the photos, then its colours, with what all listings share between
 * them. A single image is the one at the left, so there is nothing here for it. */
export function ImageWall({
  listing,
  images: { first, photos, colours, shared, shown },
  now,
  onLook,
  onFlag,
}: {
  listing: ReviewListing;
  images: Arranged;
  now: ReviewImage | undefined;
  onLook: (id: string) => void;
  onFlag: (id: string) => void;
}) {
  const tile = (image: ReviewImage) => (
    <Tile
      listing={listing}
      image={image}
      isFirst={image === first}
      now={image === now}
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
              <h2 className="m-0 tracking-normal [font:600_var(--text-md)/1.3_var(--font-body)]">
                {plural(colours.length, "colour")}
              </h2>
            )}
            {shared.map((image) => (
              <SharedLink key={image.id} listing={listing} image={image} onLook={onLook} />
            ))}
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
