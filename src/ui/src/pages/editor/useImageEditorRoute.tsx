import { type ReactNode, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useMatch, useNavigate } from "react-router-dom";
import type { Sample } from "../../api/samples";
import type { UseAutosave } from "../../hooks/useAutosave";
import { useIsPhone } from "../../phone/usePhone";
import type { ListingDetail } from "../../types";
import { LoadingLine } from "../../components/ui/EmptyState";
import { editButtonId } from "./entryLayers";
import { ImageEditorDialog, ImageValuesSheet } from "./lazyEditors";

export const IMAGE_EDITOR_ROUTE = "/listings/:name/images/:entryId";

/**
 * The image editor's route (technical design, *Editor UI*): `listings/:name/images/:entryId`
 * opens it over the listing's Images tab; closing goes back to the listing. Only a saved
 * listing has it (`autosave`), never a listing template.
 *
 * A phone has no canvas: the same `onEdit` opens the image's Values sheet, which leaves the
 * address alone, since the sheet keeps a history entry of its own for Back.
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
}): { edit: { onEdit?: (entry: string) => void }; dialog: ReactNode; covering: boolean } {
  const navigate = useNavigate();
  const routed = useMatch(IMAGE_EDITOR_ROUTE)?.params.entryId;
  const phone = useIsPhone();
  const [valuesOf, setValuesOf] = useState<string>();
  const entryId = phone ? (valuesOf ?? routed) : routed;
  const listing = detail.name;
  const base = `/listings/${encodeURIComponent(listing)}`;
  const editable = autosave !== undefined && listing !== "";
  const open = editable && entryId !== undefined;
  const close = useCallback(() => navigate(base), [navigate, base]);
  const closeValues = useCallback(() => {
    setValuesOf(undefined);
    if (routed !== undefined) navigate(base, { replace: true });
  }, [navigate, base, routed]);

  useEffect(() => {
    if (open) showImages();
  }, [open, showImages]);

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
