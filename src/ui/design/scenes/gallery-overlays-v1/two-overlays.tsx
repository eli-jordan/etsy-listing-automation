import { CameraIcon } from "@phosphor-icons/react/dist/csr/Camera";
import { GALLERY, TWO_OVERLAYS, type Entry } from "./_data";
import { EditorScreen } from "./_page";

export const meta = {
  title: "Image with two overlays · v1",
  viewport: "monitor",
  description: "Shared: image 2 carries two Polaroids (Bear's photo, Luna's proof). The list order is the paint order; the tile badge counts them.",
};

const media: Entry[] = GALLERY.map((e, i) => (i === 1 && e.kind === "mockup" ? { ...e, overlays: TWO_OVERLAYS } : e));

export default function Frame() {
  return (
    <EditorScreen
      media={media}
      preview={media[1]}
      selected={1}
      previewFoot={
        <button type="button" className="btn btn-secondary btn-sm" data-goto="gallery-overlays-v1/a-tile-panel">
          <CameraIcon aria-hidden="true" /> Edit overlays
        </button>
      }
    />
  );
}
