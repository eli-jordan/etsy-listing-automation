import { type ReactNode, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useMatch, useNavigate } from "react-router-dom";
import type { Sample } from "../../api/samples";
import type { UseAutosave } from "../../hooks/useAutosave";
import { useIsPhone } from "../../phone/usePhone";
import type { ListingDetail } from "../../types";
import { LoadingLine } from "../../components/ui/EmptyState";
import { editButtonId } from "./entryLayers";
import { ImageEditorDialog, ImageValuesSheet } from "./lazyEditors";

export const IMAGE_EDITOR_ROUTE = "/listings/:name/images/:entryId";

/** Where a phone's image page goes back to: the listing's images. */
export function imagesSection(listing: string): string {
  return `/listings/${encodeURIComponent(listing)}`;
}

/** A phone's image page by address (plan P6): the key it shows, if any (`imageKey`). */
export interface ImagePageRoute {
  key: string | undefined;
  /** Shows the page for `key`; `replace` for a step or a move that keeps the history as it is. */
  open: (key: string, replace?: boolean) => void;
  close: () => void;
}

/** Marks a history entry the images list pushed, which the page's back pops. */
const FROM_IMAGES = { fromImages: true };

/**
 * The image editor's route (technical design, *Editor UI*): `listings/:name/images/:entryId`
 * opens it over the listing's Images tab; closing goes back to the listing. Only a saved
 * listing has it (`autosave`), never a listing template.
 *
 * A phone has no canvas: the address opens the image's page instead (`imagePage`), and `onEdit`
 * opens its Values sheet, which leaves the address alone, since the sheet keeps a history entry
 * of its own for Back.
 *
 * `covering` is true while the desktop dialog fills the screen, so the page can leave its tab
 * unmounted rather than load pictures nobody sees alongside the editor's own.
 */
export function useImageEditorRoute({
  detail,
  update,
  flush,
  samples,
  autosave,
  galleryConflict,
  showImages,
}: {
  detail: ListingDetail;
  update: (patch: Record<string, unknown>) => void;
  flush: () => void;
  samples: Sample[] | null | undefined;
  autosave: Pick<UseAutosave, "save" | "refresh"> | undefined;
  /** Shown over the editor too, whose Sample changes the gallery. */
  galleryConflict?: ReactNode;
  showImages: () => void;
}): {
  edit: { onEdit?: (entry: string) => void; imagePage?: ImagePageRoute };
  dialog: ReactNode;
  covering: boolean;
} {
  const navigate = useNavigate();
  const fromImages = (useLocation().state as typeof FROM_IMAGES | null)?.fromImages === true;
  const routed = useMatch(IMAGE_EDITOR_ROUTE)?.params.entryId;
  const phone = useIsPhone();
  const [valuesOf, setValuesOf] = useState<string>();
  const entryId = phone ? valuesOf : routed;
  const listing = detail.name;
  const base = `/listings/${encodeURIComponent(listing)}`;
  const editable = autosave !== undefined && listing !== "";
  const open = editable && entryId !== undefined;
  const close = useCallback(() => navigate(base), [navigate, base]);
  const closeValues = useCallback(() => setValuesOf(undefined), []);
  const paged = phone && editable && routed !== undefined;

  useEffect(() => {
    if (open || paged) showImages();
  }, [open, paged, showImages]);

  const edited = useRef<string>(undefined);
  useEffect(() => {
    const closed = open ? undefined : edited.current;
    edited.current = open ? entryId : undefined;
    if (closed !== undefined)
      document.getElementById(editButtonId(closed))?.focus({ preventScroll: true });
  }, [open, entryId]);

  const image = {
    detail,
    samples,
    onUpdate: update,
    onFlush: flush,
    galleryConflict,
    onSaved: () => void autosave?.refresh(),
  };
  return {
    covering: open && !phone,
    edit: editable
      ? {
          onEdit: (entry: string) => {
            flush();
            if (phone) setValuesOf(entry);
            else navigate(`${base}/images/${encodeURIComponent(entry)}`);
          },
          ...(phone
            ? {
                imagePage: {
                  key: routed,
                  // A key is path-safe as it is (`imageKey`), `@` included.
                  open: (key: string, replace = false) =>
                    navigate(`${base}/images/${key}`, {
                      replace,
                      state: replace && !fromImages ? null : FROM_IMAGES,
                    }),
                  // Back to the list it came from, or, for an address opened directly, to it.
                  close: () =>
                    fromImages ? navigate(-1) : navigate(imagesSection(listing), { replace: true }),
                },
              }
            : {}),
        }
      : {},
    dialog: open && (
      <Suspense fallback={<LoadingLine />}>
        {phone ? (
          <ImageValuesSheet
            key={entryId}
            {...image}
            entryId={entryId}
            save={autosave.save}
            onClose={closeValues}
          />
        ) : (
          <ImageEditorDialog
            {...image}
            entryId={entryId}
            onSwitch={(entry) =>
              navigate(`${base}/images/${encodeURIComponent(entry)}`, { replace: true })
            }
            onClose={close}
          />
        )}
      </Suspense>
    ),
  };
}
