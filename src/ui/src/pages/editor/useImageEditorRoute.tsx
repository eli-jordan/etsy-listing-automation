import { type ReactNode, useCallback, useEffect } from "react";
import { useMatch, useNavigate } from "react-router-dom";
import { getListing } from "../../api/listings";
import type { Sample } from "../../api/samples";
import type { ListingDetail } from "../../types";
import { ImageEditorDialog } from "./ImageEditorDialog";

export const IMAGE_EDITOR_ROUTE = "/listings/:name/images/:entryId";

/**
 * The image editor's route (technical design, *Editor UI*): `listings/:name/images/:entryId`
 * opens it over the listing's Images tab; closing goes back to the listing. Only a saved
 * listing has it (`adopt` is the listing autosave's), never a listing template.
 */
export function useImageEditorRoute({
  detail,
  update,
  flush,
  samples,
  adopt,
  showImages,
}: {
  detail: ListingDetail;
  update: (patch: Record<string, unknown>) => void;
  flush: () => void;
  samples: Sample[] | null | undefined;
  adopt: ((patch: Record<string, unknown>) => void) | undefined;
  showImages: () => void;
}): { edit: { onEdit?: (entry: string) => void }; dialog: ReactNode } {
  const navigate = useNavigate();
  const entryId = useMatch(IMAGE_EDITOR_ROUTE)?.params.entryId;
  const listing = detail.name;
  const base = `/listings/${encodeURIComponent(listing)}`;
  const editable = adopt !== undefined && listing !== "";
  const open = editable && entryId !== undefined;
  const close = useCallback(() => navigate(base), [navigate, base]);

  useEffect(() => {
    if (open) showImages();
  }, [open, showImages]);

  const reread = () => {
    void getListing(listing).then((fresh) =>
      adopt?.({ media: fresh.media, issues: fresh.issues, modified_at: fresh.modified_at }),
    );
  };
  return {
    edit: editable
      ? {
          onEdit: (entry: string) => {
            flush();
            navigate(`${base}/images/${encodeURIComponent(entry)}`);
          },
        }
      : {},
    dialog: open ? (
      <ImageEditorDialog
        detail={detail}
        entryId={entryId}
        samples={samples}
        onUpdate={update}
        onFlush={flush}
        onLayersFileChanged={reread}
        onListingChanged={(patch) => adopt?.(patch)}
        onSwitch={(entry) =>
          navigate(`${base}/images/${encodeURIComponent(entry)}`, { replace: true })
        }
        onClose={close}
      />
    ) : null,
  };
}
