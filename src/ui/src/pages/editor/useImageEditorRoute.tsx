import { type ReactNode, useCallback, useEffect, useState } from "react";
import { useMatch, useNavigate } from "react-router-dom";
import { getListing } from "../../api/listings";
import type { Sample } from "../../api/samples";
import type { ListingSave } from "../../hooks/listingAutosave";
import { useIsPhone } from "../../phone/usePhone";
import type { ListingDetail } from "../../types";
import { ImageEditorDialog } from "./ImageEditorDialog";
import { ImageValuesSheet } from "./ImageValuesSheet";

export const IMAGE_EDITOR_ROUTE = "/listings/:name/images/:entryId";

/**
 * The image editor's route (technical design, *Editor UI*): `listings/:name/images/:entryId`
 * opens it over the listing's Images tab; closing goes back to the listing. Only a saved
 * listing has it (`adopt` is the listing autosave's), never a listing template.
 *
 * A phone has no canvas: the same `onEdit` opens the image's Values sheet, which leaves the
 * address alone, since the sheet keeps a history entry of its own for Back.
 */
export function useImageEditorRoute({
  detail,
  update,
  flush,
  samples,
  adopt,
  save,
  showImages,
}: {
  detail: ListingDetail;
  update: (patch: Record<string, unknown>) => void;
  flush: () => void;
  samples: Sample[] | null | undefined;
  adopt: ((patch: Record<string, unknown>) => void) | undefined;
  save: ListingSave | undefined;
  showImages: () => void;
}): { edit: { onEdit?: (entry: string) => void }; dialog: ReactNode } {
  const navigate = useNavigate();
  const routed = useMatch(IMAGE_EDITOR_ROUTE)?.params.entryId;
  const phone = useIsPhone();
  const [valuesOf, setValuesOf] = useState<string>();
  const entryId = phone ? (valuesOf ?? routed) : routed;
  const listing = detail.name;
  const base = `/listings/${encodeURIComponent(listing)}`;
  const editable = adopt !== undefined && listing !== "";
  const open = editable && entryId !== undefined;
  const close = useCallback(() => navigate(base), [navigate, base]);
  const closeValues = useCallback(() => {
    setValuesOf(undefined);
    if (routed !== undefined) navigate(base, { replace: true });
  }, [navigate, base, routed]);

  useEffect(() => {
    if (open) showImages();
  }, [open, showImages]);

  const reread = () => {
    void getListing(listing).then((fresh) =>
      adopt?.({ media: fresh.media, issues: fresh.issues, modified_at: fresh.modified_at }),
    );
  };
  const image = {
    detail,
    samples,
    onUpdate: update,
    onFlush: flush,
    onLayersFileChanged: reread,
    onListingChanged: (patch: Record<string, unknown>) => adopt?.(patch),
  };
  return {
    edit: editable
      ? {
          onEdit: (entry: string) => {
            flush();
            if (phone) setValuesOf(entry);
            else navigate(`${base}/images/${encodeURIComponent(entry)}`);
          },
        }
      : {},
    dialog:
      open &&
      (phone ? (
        <ImageValuesSheet
          key={entryId}
          {...image}
          entryId={entryId}
          save={save}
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
      )),
  };
}
