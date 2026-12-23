import { type ReactNode, Suspense } from "react";
import { LoadingLine } from "../../../components/ui/EmptyState";
import { ErrorText } from "../../../components/ui/ErrorText";
// With the page rather than the values it styles: phone/layers.css has to come after it.
import "../../../layers/editor/chrome.css";
import type { LayerEditor } from "../../../layers/editor/store";
import type { EditedImage } from "../imageLayers";
import { useImageLayers } from "../imageReads";
import { LayerValues } from "../lazyEditors";
import { Card } from "./ImagePage";

/** The image page's Layers card. It reads the image's layers itself, so they load beside the code
 * of what edits them (`LayerValues`) rather than after it. */
export function LayersCard({
  galleryConflict,
  ...image
}: EditedImage & { galleryConflict?: ReactNode; editor: LayerEditor | null }) {
  const { failure, loaded } = useImageLayers(image.detail, image.entry.id);
  const waiting = (
    <>
      {galleryConflict}
      {failure ? <ErrorText>{failure}</ErrorText> : <LoadingLine />}
    </>
  );
  return (
    <Card title="Layers" className="layer-values">
      {loaded === null ? (
        waiting
      ) : (
        <Suspense fallback={waiting}>
          <LayerValues {...image} {...loaded} galleryConflict={galleryConflict} />
        </Suspense>
      )}
    </Card>
  );
}
