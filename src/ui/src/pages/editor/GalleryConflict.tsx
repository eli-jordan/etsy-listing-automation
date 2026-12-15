import { Alert } from "../../components/ui/Alert";

/** The listing's gallery changed elsewhere, so the page's is no longer saved
 * (`ListingAutosave.loadGallery`). */
export function GalleryConflict({ message, onLoad }: { message: string; onLoad: () => void }) {
  return (
    <Alert tone="warn" className="mb-3">
      <span className="whitespace-pre-line">{message}</span>
      <button type="button" className="btn btn-secondary ml-auto shrink-0" onClick={onLoad}>
        Load saved images
      </button>
    </Alert>
  );
}
