import { GALLERY } from "./_data";
import { ClashDialog } from "./_overlays";
import { EditorScreen } from "./_page";

export const meta = {
  title: "Upload name clash · v2",
  viewport: "monitor",
  description: "Shared: Upload new under a name common-media already has. Overwrite changes the image on every listing that uses it.",
};

export default function Frame() {
  return (
    <EditorScreen
      media={GALLERY}
      preview={GALLERY[1]}
      selected={1}
      overlay={
        <ClashDialog
          onCancel={() => {}}
          onOverwrite={() => {}}
          onRename={() => {}}
          goto={{ cancel: "gallery-overlays-v2/image-picker", done: "gallery-overlays-v2/two-overlays" }}
        />
      }
    />
  );
}
