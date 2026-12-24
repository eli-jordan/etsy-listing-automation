import { MagnifyingGlassPlusIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlassPlus";
import type { ReviewImage, ReviewListing } from "../../../api/batches";
import { galleryPicture, type PictureSize } from "../../../media";
import { describe } from "../images";
import { useOnBoard } from "../pictureBoard";
import { useSceneChecked } from "../sceneCheck";
import { ClipStill } from "./ClipStill";
import { GrowingPicture } from "./GrowingPicture";
import { Trouble } from "./Trouble";
import { usePicture } from "./usePicture";

/** An image a listing is held back for, which a press opens large. */
export function HeldPicture({
  listing,
  image,
  onLarge,
}: {
  listing: ReviewListing;
  image: ReviewImage;
  onLarge: () => void;
}) {
  const url = (size: PictureSize) => galleryPicture(listing, image.entry, { size });
  const now = useSceneChecked(url("editor"));
  const picture = usePicture(now(url("editor")));
  const watch = useOnBoard(image.id, picture);
  return (
    <div className="group relative aspect-square overflow-hidden rounded-[10px] bg-surface">
      {image.kind === "video" ? (
        <ClipStill key={picture.key} url={picture.src} place={image.id} onError={picture.onError} />
      ) : (
        <GrowingPicture
          picture={picture}
          watch={watch}
          alt={describe(image)}
          fit="cover"
          standIn={url("tile")}
          print={null}
          larger={null}
        />
      )}
      <button
        type="button"
        aria-label={`${describe(image)}, larger`}
        title="Larger"
        onClick={onLarge}
        className="group/larger absolute inset-0 cursor-zoom-in rounded-[10px] border-0 bg-transparent p-0 [outline-offset:-4px]"
      >
        <span className="absolute top-[8px] right-[8px] grid size-[30px] place-items-center rounded-[50%] bg-[rgb(255_254_251/92%)] text-[15px] text-text opacity-0 group-hover:opacity-100 group-focus-visible/larger:opacity-100">
          <MagnifyingGlassPlusIcon weight="bold" aria-hidden="true" />
        </span>
      </button>
      <Trouble picture={picture} name={describe(image)} />
    </div>
  );
}
