import { useState } from "react";
import { Alert } from "../../../src/components/ui/Alert";
import type { Issue } from "../../../src/types";
import { GALLERY, type Entry, type ImageRef } from "./_data";
import { ImagePicker } from "./_overlays";
import { EditorScreen, Locator } from "./_page";

export const meta = {
  title: "Error: the overlay's sample is gone",
  viewport: "monitor",
  description: "Shared: image 5's Polaroid showed sample s8's photo and s8 was removed, so the image can't be made and deploying is blocked.",
};

const broken: Entry[] = GALLERY.map((e, i) =>
  i === 4 && e.kind === "mockup" ? { ...e, overlays: [{ ...e.overlays[0], image: { kind: "sample-photo", sample: "s8" } }] } : e,
);

const ISSUE = {
  severity: "block",
  tab: "images",
  where: "Listing Images",
  message: "Sample s8 was removed: choose another image for the Polaroid on image 5, cc1717-woman-in-elevator · island-reef",
} as unknown as Issue;

export default function Frame() {
  const [media, setMedia] = useState(broken);
  const [picking, setPicking] = useState(false);
  const fixed = media !== broken;
  const choose = (image: ImageRef) => {
    setMedia((m) => m.map((e, i) => (i === 4 && e.kind === "mockup" ? { ...e, overlays: [{ ...e.overlays[0], image }] } : e)));
    setPicking(false);
  };
  return (
    <EditorScreen
      media={media}
      preview={media[4]}
      selected={4}
      issues={fixed ? [] : [ISSUE]}
      blocked={fixed ? [] : [4]}
      previewFoot={
        fixed ? null : (
          <>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setMedia((m) => m.map((e, i) => (i === 4 && e.kind === "mockup" ? { ...e, overlays: [] } : e)))}
            >
              Remove the Polaroid
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setPicking(true)}>
              Choose another image
            </button>
          </>
        )
      }
      left={
        fixed ? undefined : (
          <div className="flex flex-col gap-3">
            <Alert tone="danger">
              <span>
                <strong>Image 5 can't be made.</strong> Its Polaroid showed sample s8's photo, and s8 was removed. Choose another
                image for it, or remove the Polaroid.
              </span>
            </Alert>
            <Locator counts={{ mustard: 2 }} />
          </div>
        )
      }
      overlay={picking && <ImagePicker current={null} onPick={choose} onClose={() => setPicking(false)} onUpload={() => {}} goto={{ upload: "gallery-overlays/upload-clash" }} />}
    />
  );
}
