import { type ReactNode, Suspense, useCallback, useEffect, useRef } from "react";
import { useLocation, useMatch, useNavigate } from "react-router-dom";
import { preferProof, type Sample } from "../../api/samples";
import type { ListingSave } from "../../hooks/listingAutosave";
import type { UseAutosave } from "../../hooks/useAutosave";
import { useIsPhone } from "../../phone/usePhone";
import { queryClient } from "../../shell/query";
import type { ListingDetail } from "../../types";
import { LoadingLine } from "../../components/ui/EmptyState";
import { editButtonId, isEditable, isLayered } from "./entryLayers";
import { keptSearch } from "./wayBack";
import { ImageEditorDialog, imageEditor, phoneLayers } from "./lazyEditors";

export const IMAGE_EDITOR_ROUTE = "/listings/:name/images/:entryId";

/** What a phone's image page edits beyond the gallery: its layers and its sample (plan P6). */
export interface ImagePageEdits {
  /** Where the listing's own saves stand: the Sample card's. */
  save: ListingSave | undefined;
  /** Shown on the Layers card too, whose Sample changes the gallery. */
  galleryConflict?: ReactNode;
  /** The image's layers or the listing's fields changed on disk: read the listing again. */
  onSaved: () => void;
  /** Settles the listing's edits, then makes `proof` its sample's preferred proof, which the
   * server applies to the gallery's images of that sample. */
  prefer: (sample: string, proof: string) => Promise<void>;
}

/**
 * The image editor's route (technical design, *Editor UI*): `listings/:name/images/:entryId`
 * opens it over the listing's Images tab; closing goes back to the listing. Only a saved
 * listing has it (`autosave`), never a listing template.
 *
 * A phone has no canvas: the address opens the image's page instead (phoneAddress.tsx), whose
 * Layers and Sample cards edit what the dialog would (`pageEdits`).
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
  autosave: Pick<UseAutosave, "save" | "refresh" | "flush"> | undefined;
  /** Shown over the editor too, whose Sample changes the gallery. */
  galleryConflict?: ReactNode;
  showImages: () => void;
}): {
  edit: {
    onEdit?: (entry: string) => void;
    pageEdits?: ImagePageEdits;
  };
  dialog: ReactNode;
  covering: boolean;
} {
  const navigate = useNavigate();
  const entryId = useMatch(IMAGE_EDITOR_ROUTE)?.params.entryId;
  const phone = useIsPhone();
  const listing = detail.name;
  const base = `/listings/${encodeURIComponent(listing)}`;
  const kept = keptSearch(useLocation().search);
  const imageUrl = (entry: string) => `${base}/images/${encodeURIComponent(entry)}${kept}`;
  const editable = autosave !== undefined && listing !== "";
  const open = editable && !phone && entryId !== undefined;
  const close = useCallback(() => navigate(base + kept), [navigate, base, kept]);

  useEffect(() => {
    if (open) showImages();
  }, [open, showImages]);

  const layers = phone ? phoneLayers : imageEditor;
  const opens = editable && detail.media.some(phone ? isLayered : isEditable);
  useEffect(() => (opens ? layers.whenQuiet() : undefined), [opens, layers]);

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
    covering: open,
    edit: editable
      ? {
          onEdit: (entry: string) => {
            flush();
            navigate(imageUrl(entry));
          },
          ...(phone
            ? {
                pageEdits: {
                  save: autosave.save,
                  galleryConflict,
                  onSaved: () => void autosave.refresh(),
                  prefer: async (sample: string, proof: string) => {
                    await autosave.flush();
                    await preferProof(listing, sample, proof);
                    // The listing's samples, and the gallery the server moved onto the proof.
                    await queryClient.invalidateQueries({ queryKey: ["samples", listing] });
                    void autosave.refresh();
                  },
                },
              }
            : {}),
        }
      : {},
    dialog: open && (
      <Suspense fallback={<LoadingLine />}>
        <ImageEditorDialog
          {...image}
          entryId={entryId}
          onSwitch={(entry) => navigate(imageUrl(entry), { replace: true })}
          onClose={close}
        />
      </Suspense>
    ),
  };
}
