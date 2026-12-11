import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { useState, type ReactNode } from "react";
import { Chip } from "../../../src/components/ui/Chip";
import { Dialog } from "../../../src/components/ui/Dialog";
import { COLOURS, GALLERY, SAMPLES, TEMPLATES, polaroid, type Entry, type ImageRef, type Polaroid } from "./_data";
import { ClashDialog, ImagePicker, OverlayList, Picture } from "./_overlays";
import { EditorScreen } from "./_page";

export const meta = {
  title: "B · Overlays in the Add image flow · v1",
  viewport: "monitor",
  description: "Direction B: adding a mockup is a dialog (template, colour, sample, overlays) with a live preview; Edit image on a tile reopens it.",
};

type Mockup = Extract<Entry, { kind: "mockup" }>;
type Step = "template" | "colour" | "sample" | "overlays";

const DRAFT: Mockup = {
  kind: "mockup",
  template: "cc1717-folded-with-hat-and-leaf",
  colour: "mustard",
  sample: { id: "s4", proof: "v2" },
  overlays: [polaroid({ kind: "sample-photo", sample: "s4" }, "bottom-right", "your photo")],
};

// The gallery before the add: image 2 (the polaroid one) is what this dialog makes.
const BEFORE = GALLERY.filter((_, i) => i !== 1);

function StepBox({ n, title, value, open, onOpen, children }: { n: number; title: string; value: ReactNode; open: boolean; onOpen: () => void; children: ReactNode }) {
  return (
    <section className={open ? "go-step go-step--open" : "go-step"}>
      <button type="button" className="go-step__head" aria-expanded={open} onClick={onOpen}>
        <span className="go-step__num">{open ? n : <CheckIcon weight="bold" aria-hidden="true" />}</span>
        <strong className="text-sm">{title}</strong>
        <span className="ml-auto text-xs text-ink-soft truncate max-w-[230px]">{value}</span>
      </button>
      {open && <div className="go-step__body">{children}</div>}
    </section>
  );
}

export default function Frame() {
  const [media, setMedia] = useState<Entry[]>(BEFORE);
  const [selected, setSelected] = useState(0);
  // Which image the dialog edits: "new" while adding, an index for Edit image, null when shut.
  const [target, setTarget] = useState<"new" | number | null>("new");
  const [draft, setDraft] = useState<Mockup>(DRAFT);
  const [step, setStep] = useState<Step>("overlays");
  const [open, setOpen] = useState<number | null>(0);
  const [picking, setPicking] = useState<number | null>(null);
  const [clash, setClash] = useState(false);

  // Editing an existing image changes it in place, so the tile updates as you go.
  const update = (next: Mockup) => {
    setDraft(next);
    if (typeof target === "number") setMedia((m) => m.map((e, i) => (i === target ? next : e)));
  };
  const setOverlays = (overlays: Polaroid[]) => update({ ...draft, overlays });
  const pickImage = (image: ImageRef) => {
    if (picking !== null)
      setOverlays(draft.overlays.map((o, i) => (i === picking ? { ...o, image, fit: image.kind === "sample-proof" ? "whole" : o.fit } : o)));
    setPicking(null);
  };
  const twins = media
    .map((e, i) => [e, i] as const)
    .filter(([e, i]) => e.kind === "mockup" && e.template === draft.template && e.colour === draft.colour && i !== target);
  const s = SAMPLES.find((x) => x.id === draft.sample.id);

  const dialog =
    target === null ? null : (
      <Dialog
        title={target === "new" ? "Add image" : `Image ${target + 1}`}
        onClose={() => setTarget(null)}
        closeButton
        className="go-add"
      >
        <div className="go-add__body">
          <div className="go-add__steps">
            <StepBox n={1} title="Template" value={draft.template} open={step === "template"} onOpen={() => setStep("template")}>
              <div className="go-tmpl-pick">
                {Object.values(TEMPLATES).map((t) => (
                  <button
                    key={t.name}
                    type="button"
                    className={t.name === draft.template ? "go-tmpl-opt go-tmpl-opt--on" : "go-tmpl-opt"}
                    onClick={() => update({ ...draft, template: t.name })}
                  >
                    <img src={t.photo} alt="" />
                    {t.name}
                  </button>
                ))}
              </div>
            </StepBox>
            <StepBox n={2} title="Colour" value={draft.colour} open={step === "colour"} onOpen={() => setStep("colour")}>
              <div className="chips">
                {COLOURS.map((c) => (
                  <Chip key={c} role="radio" on={c === draft.colour} onClick={() => update({ ...draft, colour: c })}>
                    {c}
                  </Chip>
                ))}
              </div>
            </StepBox>
            <StepBox n={3} title="Sample" value={s ? `${s.label} · proof ${draft.sample.proof}` : ""} open={step === "sample"} onOpen={() => setStep("sample")}>
              <select
                className="sample-picker w-full"
                aria-label="Sample printed"
                value={`${draft.sample.id}/${draft.sample.proof}`}
                onChange={(e) => {
                  const [id, proof] = e.target.value.split("/");
                  update({ ...draft, sample: { id, proof } });
                }}
              >
                {SAMPLES.filter((x) => x.proofs.length > 0).map((x) => (
                  <optgroup key={x.id} label={x.label}>
                    {x.proofs.map((p, i) => (
                      <option key={p.id} value={`${x.id}/${p.id}`}>{`${x.label} · Proof ${i + 1} · ${p.model}`}</option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </StepBox>
            <StepBox
              n={4}
              title="Overlays"
              value={draft.overlays.length === 0 ? "None" : draft.overlays.length === 1 ? "1 Polaroid" : `${draft.overlays.length} Polaroids`}
              open={step === "overlays"}
              onOpen={() => setStep("overlays")}
            >
              <span className="hint">Optional. Drawn on top of this image only.</span>
              <OverlayList
                overlays={draft.overlays}
                selected={open}
                onSelect={setOpen}
                onChange={setOverlays}
                onPickImage={setPicking}
                defaultImage={{ kind: "sample-photo", sample: draft.sample.id }}
              />
            </StepBox>
          </div>
          <div className="go-add__preview">
            <Picture entry={draft} />
            {twins.length > 0 && (
              <p className="hint m-0 text-center">
                {`${draft.template} · ${draft.colour} is already image ${twins.map(([, i]) => i + 1).join(" and ")}. This is a separate image with its own sample and overlays.`}
              </p>
            )}
          </div>
        </div>
        <div className="go-dialog-actions">
          {target === "new" ? (
            <>
              <button type="button" className="btn btn-ghost" onClick={() => setTarget(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setMedia((m) => [...m.slice(0, 1), draft, ...m.slice(1)]);
                  setSelected(1);
                  setTarget(null);
                }}
              >
                Add to gallery as image 2
              </button>
            </>
          ) : (
            <>
              <span className="mr-auto text-xs text-ink-soft self-center">Changes are saved as you make them.</span>
              <button type="button" className="btn btn-primary" onClick={() => setTarget(null)}>
                Done
              </button>
            </>
          )}
        </div>
      </Dialog>
    );

  return (
    <EditorScreen
      media={media}
      preview={media[selected] ?? null}
      selected={selected}
      onSelect={setSelected}
      reelAction={
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => {
            setDraft({ ...DRAFT, overlays: [] });
            setStep("template");
            setOpen(null);
            setTarget("new");
          }}
        >
          <PlusIcon weight="bold" aria-hidden="true" /> Add image
        </button>
      }
      tileFoot={(e, i) =>
        e.kind === "mockup" ? (
          <button
            type="button"
            className="btn btn-secondary go-tile__btn"
            onClick={() => {
              setSelected(i);
              setDraft(e);
              setStep("overlays");
              setOpen(e.overlays.length > 0 ? 0 : null);
              setTarget(i);
            }}
          >
            <PencilSimpleIcon aria-hidden="true" /> Edit image
          </button>
        ) : null
      }
      overlay={
        <>
          {dialog}
          {picking !== null && (
            <ImagePicker current={draft.overlays[picking]?.image ?? null} onPick={pickImage} onClose={() => setPicking(null)} onUpload={() => setClash(true)} goto={{ upload: "gallery-overlays-v1/upload-clash" }} />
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
