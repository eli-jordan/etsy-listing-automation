import { useCallback, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { LightboxItem } from "../../../components/Lightbox";
import type { MediaEntry } from "../../../types";
import type { ImagePageRoute } from "../useImageEditorRoute";
import { imageIndex, imageKey } from "./imageAddress";

/**
 * Edit from the phone's slideshow (spec R5, plan P8). The hero's Lightbox is a history entry of
 * its own, on the listing's address, so a phone's Back closes it. Edit pushes the image's page
 * over it (`/listings/:name/images/<key>`, the one image page, which the Listing images section
 * holds), and the page's back pops to the slideshow again.
 *
 * The page lives in another section, so the slideshow is not mounted under it: the editor, which
 * stays mounted across its sections, remembers which picture the page last showed, by its
 * gallery id (`galleryIds`), and the slideshow reopens on it wherever the edit moved it.
 */

/** Where the slideshow reopens: the picture the page showed, and where it was if it went. */
export interface Landing {
  id: string;
  index: number;
}

export interface SlideshowEdit {
  landing: Landing | undefined;
  onEdit: (index: number) => void;
}

/** Marks the history entry the hero's tap pushes: the slideshow is open on it. */
interface SlideshowState {
  slideshow?: boolean;
}

/** The slideshow as a history entry: open on the entry the hero's tap pushed. */
export function useSlideshowEntry(): { open: boolean; show: () => void; hide: () => void } {
  const { pathname, search, state } = useLocation();
  const navigate = useNavigate();
  const open = (state as SlideshowState | null)?.slideshow === true;
  const show = useCallback(
    () => navigate({ pathname, search }, { state: { slideshow: true } satisfies SlideshowState }),
    [navigate, pathname, search],
  );
  const hide = useCallback(() => navigate(-1), [navigate]);
  return { open, show, hide };
}

/** The picture the slideshow reopens on: `landing`'s, else the one now in its old place. */
export function landingIndex(items: readonly LightboxItem[], landing: Landing): number {
  const at = items.findIndex((item) => item.id === landing.id);
  return at === -1 ? Math.max(0, Math.min(landing.index, items.length - 1)) : at;
}

/**
 * The editor's side: Edit opens the page for the picture at an index, and while a page the
 * slideshow opened is showing, the picture it shows is remembered for the way back. `undefined`
 * where the editor has no image addresses (a listing template, a listing not saved yet).
 */
export function useSlideshowEdit({
  media,
  items,
  page,
  edit,
}: {
  media: readonly MediaEntry[];
  items: readonly LightboxItem[];
  page: ImagePageRoute | undefined;
  edit: ((key: string) => void) | undefined;
}): SlideshowEdit | undefined {
  const [landing, setLanding] = useState<Landing>();
  const index = page?.fromSlideshow === true ? imageIndex(media, page.key) : null;
  const id = index === null ? undefined : items[index]?.id;
  // Kept from earlier renders: the slideshow reads it after the page has gone.
  if (id !== undefined && index !== null && (landing?.id !== id || landing.index !== index))
    setLanding({ id, index });
  if (edit === undefined) return undefined;
  return { landing, onEdit: (at: number) => edit(imageKey(media, at)) };
}
