import { Alert } from "../../components/ui/Alert";

/** The listing's gallery changed elsewhere, so the page's is no longer saved
 * (`ListingAutosave.loadGallery`). It stays on screen, since the gallery is far down the page. */
export function GalleryConflict({ message, onLoad }: { message: string; onLoad: () => void }) {
  return (
    <Alert
      tone="warn"
      className="gallery-conflict sticky top-3 z-10 mb-3 phone:top-(--editor-under-pins) phone:flex-wrap"
    >
      <span className="flex-1 whitespace-pre-line phone:basis-[calc(100%-40px)]">{message}</span>
      <button type="button" className="btn btn-secondary ml-auto shrink-0" onClick={onLoad}>
        Load saved images
      </button>
    </Alert>
  );
}
