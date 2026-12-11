// What the three edit dialogs share: the draft they edit (sample and overlays; template and
// colour are fixed), the image picker and clash prompt they open, the page behind them and
// their Save / Cancel row. Nothing reaches the gallery until Save.
import { LockSimpleIcon } from "@phosphor-icons/react/dist/csr/LockSimple";
import { useState, type ReactNode } from "react";
import { GALLERY, entryLabel, type ImageRef, type Mockup, type Polaroid } from "./_data";
import { ClashDialog, ImagePicker } from "./_overlays";
import { EditorScreen } from "./_page";

/** The image every dialog opens on: image 2, Folded · mustard with Bear's photo on a Polaroid. */
export const EDITED = 1;
export const START = GALLERY[EDITED] as Mockup;
export const STRIP = "gallery-overlays-v2/strip";

export function useDraft(start: Mockup = START) {
  const [draft, setDraft] = useState<Mockup>(start);
  const [picking, setPicking] = useState<number | null>(null);
  const [clash, setClash] = useState(false);
  const setOverlays = (overlays: Polaroid[]) => setDraft((d) => ({ ...d, overlays }));
  const setOverlay = (i: number, o: Polaroid) => setOverlays(draft.overlays.map((x, j) => (j === i ? o : x)));
  const setSample = (id: string, proof: string) => setDraft((d) => ({ ...d, sample: { id, proof } }));
  const move = (from: number, to: number) => {
    const next = [...draft.overlays];
    const [o] = next.splice(from, 1);
    next.splice(to, 0, o);
    setOverlays(next);
  };
  const pick = (image: ImageRef) => {
    if (picking !== null) {
      const o = draft.overlays[picking];
      setOverlay(picking, { ...o, image, fit: image.kind === "sample-proof" ? "whole" : "fill" });
    }
    setPicking(null);
  };
  // The picker and the clash prompt sit over whichever dialog opened them.
  const layers = (
    <>
      {picking !== null && (
        <ImagePicker
          current={draft.overlays[picking]?.image ?? null}
          onPick={pick}
          onClose={() => setPicking(null)}
          onUpload={() => setClash(true)}
          goto={{ upload: "gallery-overlays-v2/upload-clash" }}
        />
      )}
      {clash && (
        <ClashDialog
          onCancel={() => setClash(false)}
          onOverwrite={() => {
            pick({ kind: "file", ref: "common-media/your-photo-here.png" });
            setClash(false);
          }}
          onRename={() => {
            pick({ kind: "file", ref: "common-media/your-photo-here.png" });
            setClash(false);
          }}
        />
      )}
    </>
  );
  return { draft, setOverlays, setOverlay, setSample, move, setPicking, layers };
}

/** The Images tab behind a dialog. */
export function Behind({ preview, left, overlay }: { preview?: Mockup; left?: ReactNode; overlay: ReactNode }) {
  return <EditorScreen media={GALLERY} preview={preview ?? START} selected={EDITED} left={left} overlay={overlay} />;
}

/** Template and colour, shown and fixed: the locator owns them. */
export function Fixed({ entry, index = EDITED }: { entry: Mockup; index?: number }) {
  return (
    <span className="go-fixed" title="Set where the image was added: the template list">
      <LockSimpleIcon aria-hidden="true" />
      Image {index + 1} · {entryLabel(entry)}
    </span>
  );
}

export function Actions({ dirty = true }: { dirty?: boolean }) {
  return (
    <div className="go-dialog-actions">
      <button type="button" className="btn btn-ghost mr-auto" data-goto={STRIP} title="Keeps this image as it was and adds the edited one after it">
        Save as a new image
      </button>
      <button type="button" className="btn btn-ghost" data-goto={STRIP}>
        Cancel
      </button>
      <button type="button" className="btn btn-primary" disabled={!dirty} data-goto={STRIP}>
        Save
      </button>
    </div>
  );
}
