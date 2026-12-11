import { useState } from "react";
import { STOCK_LISTING, type Entry, type ImageRef } from "./_data";
import { ImagePicker } from "./_overlays";
import { EditorScreen } from "./_page";

export const meta = {
  title: "Stock listing: image picker · v2",
  viewport: "monitor",
  description: "Shared: a stock listing has no samples, so the picker opens on the Media library and offers only it and Upload new.",
};

const base: Entry[] = [
  { kind: "mockup", template: "cc1717-hanging-on-fence", colour: "butter", sample: { id: "s1", proof: "v1" }, overlays: [] },
  { kind: "mockup", template: "cc1717-hanging-on-fence", colour: "butter", sample: { id: "s1", proof: "v1" }, overlays: [{ type: "polaroid", image: null, caption: "", corner: "bottom-right", fit: "fill" }] },
  { kind: "mockup", template: "cc1717-woman-in-elevator", colour: "ivory", sample: { id: "s1", proof: "v1" }, overlays: [] },
  { kind: "file", ref: "common-media/cc1717-size-guide-male-and-female.png" },
];

export default function Frame() {
  const [media, setMedia] = useState(base);
  const [open, setOpen] = useState(true);
  const set = (image: ImageRef) => {
    setMedia((m) => m.map((e, i) => (i === 1 && e.kind === "mockup" ? { ...e, overlays: [{ ...e.overlays[0], image }] } : e)));
    setOpen(false);
  };
  return (
    <EditorScreen
      name={STOCK_LISTING}
      custom={false}
      media={media}
      preview={media[1]}
      selected={1}
      overlay={
        open && (
          <ImagePicker
            custom={false}
            current={null}
            onPick={set}
            onClose={() => setOpen(false)}
            onUpload={() => {}}
            goto={{ upload: "gallery-overlays-v2/upload-clash" }}
          />
        )
      }
    />
  );
}
