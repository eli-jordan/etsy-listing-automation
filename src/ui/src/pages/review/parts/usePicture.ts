import { useState } from "react";
import type { ReviewImage, ReviewListing } from "../../../api/batches";
import { withoutLayers } from "../../../hooks/useLayersShown";
import { galleryPicture, type PictureSize } from "../../../media";
import { useSceneChecked } from "../sceneCheck";

/** How loading an image has gone. */
export interface Picture {
  src: string;
  /** Changes with each try, so the element is a new one: the same address is asked for again,
   * and an old picture never stands in for a new one. */
  key: string;
  /** Its layers can't be drawn, so it is the plain mockup. */
  plain: boolean;
  failed: boolean;
  onError: () => void;
  retry: () => void;
}

const fresh = (url: string) => ({ url, tries: 0, plain: false, failed: false });

/** The picture at `url`: without its layers when those can't be drawn, and tried again on
 * `retry`. */
export function usePicture(url: string): Picture {
  const [met, setMet] = useState(() => fresh(url));
  const now = met.url === url ? met : fresh(url);
  const src = now.plain ? withoutLayers(url) : url;
  return {
    src,
    key: `${src} ${now.tries}`,
    plain: now.plain && !now.failed,
    failed: now.failed,
    onError: () =>
      setMet(withoutLayers(src) === src ? { ...now, failed: true } : { ...now, plain: true }),
    retry: () => setMet({ ...fresh(url), tries: now.tries + 1 }),
  };
}

/** An image's picture at the size it is looked at, with its address in any size: as the listing has
 * it, or where it is `now`. */
export function usePictureOf(listing: ReviewListing, { entry }: ReviewImage) {
  const url = (size: PictureSize) => galleryPicture(listing, entry, { size });
  const now = useSceneChecked(url("editor"));
  const picture = usePicture(now(url("editor")));
  return { url, now, picture };
}
