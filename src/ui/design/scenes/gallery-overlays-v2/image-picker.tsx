import { GALLERY } from "./_data";
import { ImagePicker } from "./_overlays";
import { EditorScreen } from "./_page";

export const meta = {
  title: "Pick the overlay's image · v2",
  viewport: "monitor",
  description: "Shared by A and B: Sample photos, Sample proofs, Media library and Upload new. A sample photo follows the sample.",
};

export default function Frame() {
  return (
    <EditorScreen
      media={GALLERY}
      preview={GALLERY[1]}
      selected={1}
      overlay={
        <ImagePicker
          current={{ kind: "sample-photo", sample: "s4" }}
          onPick={() => {}}
          onClose={() => {}}
          onUpload={() => {}}
          goto={{ pick: "gallery-overlays-v2/two-overlays", cancel: "gallery-overlays-v2/edit/a-canvas", upload: "gallery-overlays-v2/upload-clash" }}
        />
      }
    />
  );
}
