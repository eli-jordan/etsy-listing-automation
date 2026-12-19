import { type ReactNode, Suspense, useCallback, useEffect, useRef } from "react";
import { useLocation, useMatch, useNavigate } from "react-router-dom";
import { preferProof, type Sample } from "../../api/samples";
import type { ListingSave } from "../../hooks/listingAutosave";
import type { UseAutosave } from "../../hooks/useAutosave";
import { useIsPhone } from "../../phone/usePhone";
import { queryClient } from "../../shell/query";
import type { ListingDetail } from "../../types";
import { LoadingLine } from "../../components/ui/EmptyState";
import { editButtonId } from "./entryLayers";
import { ImageEditorDialog } from "./lazyEditors";

export const IMAGE_EDITOR_ROUTE = "/listings/:name/images/:entryId";

/** Where a phone's image page goes back to: the listing's Listing images section (plan P3). */
export function imagesSection(listing: string): string {
  return `/listings/${encodeURIComponent(listing)}/images`;
}

/** A phone's image page by address (plan P6): the key it shows, if any (`imageKey`). */
export interface ImagePageRoute {
  key: string | undefined;
  /** Shows the page for `key`; `replace` for a step or a move that keeps the history as it is. */
  open: (key: string, replace?: boolean) => void;
  close: () => void;
}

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

/** Marks a history entry the images list pushed, which the page's back pops. */
const FROM_IMAGES = { fromImages: true };

/**
 * The image editor's route (technical design, *Editor UI*): `listings/:name/images/:entryId`
 * opens it over the listing's Images tab; closing goes back to the listing. Only a saved
 * listing has it (`autosave`), never a listing template.
 *
 * A phone has no canvas: the address opens the image's page instead (`imagePage`), whose Layers
 * and Sample cards edit what the dialog would (`pageEdits`).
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
    imagePage?: ImagePageRoute;
    pageEdits?: ImagePageEdits;
  };
  dialog: ReactNode;
  covering: boolean;
} {
  const navigate = useNavigate();
  const fromImages = (useLocation().state as typeof FROM_IMAGES | null)?.fromImages === true;
  const routed = useMatch(IMAGE_EDITOR_ROUTE)?.params.entryId;
  const phone = useIsPhone();
  const entryId = routed;
  const listing = detail.name;
  const base = `/listings/${encodeURIComponent(listing)}`;
  const editable = autosave !== undefined && listing !== "";
  const open = editable && !phone && entryId !== undefined;
  const close = useCallback(() => navigate(base), [navigate, base]);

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
    covering: open,
    edit: editable
      ? {
          // A phone's address opens the image's page, which holds what the dialog edits.
          onEdit: (entry: string) => {
            flush();
            navigate(`${base}/images/${encodeURIComponent(entry)}`, {
              state: phone ? FROM_IMAGES : null,
            });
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
        <ImageEditorDialog
          {...image}
          entryId={entryId}
          onSwitch={(entry) =>
            navigate(`${base}/images/${encodeURIComponent(entry)}`, { replace: true })
          }
          onClose={close}
        />
      </Suspense>
    ),
  };
}
