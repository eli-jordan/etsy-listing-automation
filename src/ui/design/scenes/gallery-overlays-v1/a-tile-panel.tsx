import { CameraIcon } from "@phosphor-icons/react/dist/csr/Camera";
import { useState } from "react";
import { GALLERY, entryLabel, type Entry, type ImageRef, type Polaroid } from "./_data";
import { ClashDialog, ImagePicker, OverlayList, Picture } from "./_overlays";
import { EditorScreen } from "./_page";

export const meta = {
  title: "A · Overlays panel per tile · v1",
  viewport: "monitor",
  description: "Direction A: each mockup tile has an Overlays button that swaps the left column for its overlays panel; the stage is the live preview.",
};

export default function Frame() {
  const [media, setMedia] = useState<Entry[]>(GALLERY);
  const [selected, setSelected] = useState<number>(1);
  const [editing, setEditing] = useState<number | null>(1);
  const [open, setOpen] = useState<number | null>(0);
  const [picking, setPicking] = useState<number | null>(null);
  const [clash, setClash] = useState(false);

  const entry = media[editing ?? selected];
  const overlays = entry?.kind === "mockup" ? entry.overlays : [];
  const setOverlays = (next: Polaroid[]) =>
    setMedia((m) => m.map((e, i) => (i === editing && e.kind === "mockup" ? { ...e, overlays: next } : e)));
  const pickImage = (image: ImageRef) => {
    if (picking !== null) setOverlays(overlays.map((o, i) => (i === picking ? { ...o, image, fit: image.kind === "sample-proof" ? "whole" : o.fit } : o)));
    setPicking(null);
  };

  const panel =
    editing !== null && entry?.kind === "mockup" ? (
      <section className="go-panel" aria-label="Overlays">
        <div className="go-panel__head">
          <Picture entry={entry} className="go-panel__thumb" />
          <div className="min-w-0 flex-1">
            <h2 className="m-0 font-heading text-lg">Overlays · image {editing + 1}</h2>
            <span className="block text-2xs text-ink-soft truncate">{entryLabel(entry)}</span>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setEditing(null)}>
            Done
          </button>
        </div>
        <p className="hint m-0">Drawn on top of this image only. Changes show on the stage as you make them.</p>
        <OverlayList
          overlays={overlays}
          selected={open}
          onSelect={setOpen}
          onChange={setOverlays}
          onPickImage={setPicking}
          defaultImage={{ kind: "sample-photo", sample: entry.sample.id }}
        />
      </section>
    ) : undefined;

  return (
    <EditorScreen
      media={media}
      preview={entry ?? null}
      selected={editing ?? selected}
      onSelect={(i) => {
        setSelected(i);
        if (editing !== null) setEditing(media[i].kind === "mockup" ? i : null);
        setOpen(0);
      }}
      left={panel}
      tileFoot={(e, i) =>
        e.kind === "mockup" ? (
          <button
            type="button"
            className="btn btn-secondary go-tile__btn"
            aria-expanded={editing === i}
            onClick={() => {
              setSelected(i);
              setEditing(i);
              setOpen(e.overlays.length > 0 ? 0 : null);
            }}
          >
            <CameraIcon aria-hidden="true" />
            {e.overlays.length === 0 ? "Overlays" : `Overlays · ${e.overlays.length}`}
          </button>
        ) : null
      }
      overlay={
        <>
          {picking !== null && (
            <ImagePicker current={overlays[picking]?.image ?? null} onPick={pickImage} onClose={() => setPicking(null)} onUpload={() => setClash(true)} goto={{ upload: "gallery-overlays-v1/upload-clash" }} />
          )}
          {clash && (
            <ClashDialog
              onCancel={() => setClash(false)}
              onOverwrite={() => {
                pickImage({ kind: "file", ref: "common-media/your-photo-here.png" });
                setClash(false);
              }}
              onRename={() => {
                pickImage({ kind: "file", ref: "common-media/your-photo-here.png" });
                setClash(false);
              }}
            />
          )}
        </>
      }
    />
  );
}
