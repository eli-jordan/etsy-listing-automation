import type { ReviewImage, ReviewListing } from "../../../api/batches";
import { describe } from "../images";
import { FIRST, useOnBoard } from "../pictureBoard";
import { ClipStill } from "./ClipStill";
import { GrowingPicture } from "./GrowingPicture";
import { PlayingClip } from "./PlayingClip";
import { Trouble } from "./Trouble";
import { usePictureOf } from "./usePicture";

/** The image being looked at, whole or close up. A video plays, unless it is `covered`. */
export function LookedAt({
  listing,
  image,
  isFirst = false,
  zoomed,
  side,
  large = false,
  covered = false,
  beside = false,
  onShape,
}: {
  listing: ReviewListing;
  image: ReviewImage;
  /** The listing's first image. */
  isFirst?: boolean;
  zoomed: boolean;
  /** Its place's longer side in CSS pixels. */
  side: number;
  /** It is over the page, in a place of its own shape, and nothing waits for it. */
  large?: boolean;
  /** The same image is large over it. */
  covered?: boolean;
  /** It is next to the one looked at and out of sight, so the picture it has is large enough. */
  beside?: boolean;
  onShape?: (shape: number) => void;
}) {
  const { url, now, picture } = usePictureOf(listing, image);
  // What every listing has isn't what this one waits for.
  const place = isFirst ? FIRST : "left";
  // The first image is what the seller looks at first, so its small one on the wall won't do.
  const small = isFirst ? "" : image.id;
  const watch = useOnBoard(large || image.kind === "shared" ? null : place, picture, small);
  const isVideo = image.kind === "video";
  const isStill = covered || beside;
  const grows = (zoomed || large) && !beside;
  return (
    <>
      {isVideo && isStill && (
        <ClipStill url={picture.src} place={null} fit="contain" onError={picture.onError} />
      )}
      {isVideo && !isStill && (
        <PlayingClip
          key={picture.key}
          picture={picture}
          watch={watch}
          label={describe(image)}
          aside={!large}
        />
      )}
      {!isVideo && (
        <GrowingPicture
          picture={picture}
          watch={watch}
          alt={describe(image)}
          fit={large ? "own" : "contain"}
          urgent={!beside}
          standIn={url("tile")}
          print={zoomed ? image.print : null}
          larger={grows ? { url: now(url("full")), from: "editor", side } : null}
          {...(onShape && { onShape })}
        />
      )}
      <Trouble picture={picture} name={describe(image)} />
    </>
  );
}
