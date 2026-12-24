import type { ReviewImage, ReviewListing } from "../../../api/batches";
import { galleryPicture, type PictureSize } from "../../../media";
import { describe } from "../images";
import { FIRST, useOnBoard } from "../pictureBoard";
import { useSceneChecked } from "../sceneCheck";
import { GrowingPicture } from "./GrowingPicture";
import { PlayingClip } from "./PlayingClip";
import { Trouble } from "./Trouble";
import { usePicture } from "./usePicture";

/** The image being looked at, whole or close up. A video plays. */
export function LookedAt({
  listing,
  image,
  isFirst,
  zoomed,
  side,
}: {
  listing: ReviewListing;
  image: ReviewImage;
  /** The listing's first image. */
  isFirst: boolean;
  zoomed: boolean;
  /** Its place's longer side in CSS pixels. */
  side: number;
}) {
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
      {image.kind === "video" ? (
        <PlayingClip
          key={picture.key}
          picture={picture}
          watch={watch}
          label={describe(image)}
          aside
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
