import { ArrowDownIcon } from "@phosphor-icons/react/dist/csr/ArrowDown";
import { ArrowUpIcon } from "@phosphor-icons/react/dist/csr/ArrowUp";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useState } from "react";
import { Segmented } from "../../../../src/components/ui/Segmented";
import { ALL_PROOFS, CORNERS, PRESETS, resolveImage, type Fit } from "../_data";
import { Actions, Behind, Fixed, useDraft } from "../_edit";

export const meta = {
  title: "Edit dialog C · Presets sheet · v2",
  viewport: "monitor",
  description: "A side sheet, no modal: the page's own stage is the live preview; proofs as a grid, overlays as one-click presets, fine-tuning folded away.",
};

/** The small corner mark a preset button wears. */
function Glyph({ corner }: { corner: string }) {
  return (
    <span className={`go-corner__glyph go-corner__glyph--${corner}`} aria-hidden="true">
      <span />
    </span>
  );
}

export default function Frame() {
  const d = useDraft();
  const [open, setOpen] = useState<number | null>(null);
  const n = d.draft.overlays.length;

  const sheet = (
    <aside className="go-c" role="dialog" aria-label="Edit image">
      <div className="go-c__head">
        <h2 className="m-0 font-heading text-lg">Edit image</h2>
        <button type="button" className="btn-icon ml-auto" aria-label="Cancel" data-goto="gallery-overlays-v2/strip">
          <XIcon aria-hidden="true" />
        </button>
      </div>
      <Fixed entry={d.draft} />
      <p className="hint m-0">The big picture shows your changes. Nothing is saved until Save.</p>

      <section className="go-c__sec" aria-label="Prints">
        <span className="go-label">Prints</span>
        <div className="go-c__grid" role="radiogroup" aria-label="Sample">
          {ALL_PROOFS.map(({ sample, proof }) => {
            const on = d.draft.sample.id === sample.id && d.draft.sample.proof === proof.id;
            return (
              <button
                key={`${sample.id}/${proof.id}`}
                type="button"
                role="radio"
                aria-checked={on}
                className={on ? "go-choice go-choice--on" : "go-choice"}
                onClick={() => d.setSample(sample.id, proof.id)}
              >
                <span className="go-choice__face">
                  <img src={proof.url} alt="" />
                </span>
                <span className="go-choice__label">{sample.label.split(" (")[0]}</span>
                <span className="go-choice__sub">{proof.model}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="go-c__sec" aria-label="Overlays">
        <span className="go-label">Add an overlay</span>
        <div className="go-c__presets">
          {PRESETS.map((p) => {
            const made = p.make(d.draft.sample.id, d.draft.sample.proof);
            return (
              <button
                key={p.id}
                type="button"
                className="go-c__preset"
                onClick={() => {
                  d.setOverlays([...d.draft.overlays, made]);
                  setOpen(null);
                }}
              >
                <Glyph corner={made.corner} />
                {p.label}
              </button>
            );
          })}
        </div>
        {n === 0 && <p className="text-sm text-ink-soft m-0">No overlays. The mockup shows as it is.</p>}
        {d.draft.overlays.map((o, i) => {
          const r = resolveImage(o.image);
          return (
            <div key={i} className="go-c__card">
              <div className="go-c__cardhead">
                <span className="go-row__thumb">{r.url && <img src={r.url} alt="" />}</span>
                <span className="min-w-0 flex-1">
                  <strong className="block text-sm truncate">{r.label}</strong>
                  <span className="block text-2xs text-ink-soft">
                    Polaroid · {CORNERS.find((c) => c.value === o.corner)?.label.toLowerCase()}
                    {o.caption ? ` · “${o.caption}”` : ""}
                  </span>
                </span>
                {n > 1 && (
                  <>
                    <button type="button" className="btn-icon go-row__btn" aria-label="Paint earlier" disabled={i === 0} onClick={() => d.move(i, i - 1)}>
                      <ArrowUpIcon aria-hidden="true" />
                    </button>
                    <button type="button" className="btn-icon go-row__btn" aria-label="Paint later" disabled={i === n - 1} onClick={() => d.move(i, i + 1)}>
                      <ArrowDownIcon aria-hidden="true" />
                    </button>
                  </>
                )}
                <button type="button" className="btn-icon go-row__btn" aria-label="Remove" onClick={() => d.setOverlays(d.draft.overlays.filter((_, j) => j !== i))}>
                  <XIcon aria-hidden="true" />
                </button>
              </div>
              <div className="go-c__quick">
                <button type="button" className="btn btn-link btn-sm" onClick={() => d.setPicking(i)}>
                  Change image
                </button>
                <button type="button" className="btn btn-link btn-sm" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
                  {open === i ? "Fewer options" : "Caption, corner, fit"}
                </button>
              </div>
              {open === i && (
                <div className="go-c__more">
                  <label className="go-field">
                    <span className="go-label">Caption</span>
                    <input className="input go-caption-input" value={o.caption} placeholder="No caption" onChange={(e) => d.setOverlay(i, { ...o, caption: e.target.value })} />
                  </label>
                  <div className="go-field">
                    <span className="go-label">Corner</span>
                    <div className="flex gap-1" role="radiogroup" aria-label="Corner">
                      {CORNERS.map((c) => (
                        <button
                          key={c.value}
                          type="button"
                          role="radio"
                          aria-checked={o.corner === c.value}
                          aria-label={c.label}
                          title={c.label}
                          className={o.corner === c.value ? "go-corner go-corner--on" : "go-corner"}
                          onClick={() => d.setOverlay(i, { ...o, corner: c.value })}
                        >
                          <Glyph corner={c.value} />
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="go-field">
                    <span className="go-label">Fit</span>
                    <Segmented<Fit>
                      label="Fit"
                      value={o.fit}
                      onChange={(fit) => d.setOverlay(i, { ...o, fit })}
                      options={[
                        { value: "fill", label: "Fill (crop)" },
                        { value: "whole", label: "Whole" },
                      ]}
                    />
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </section>
      <div className="go-c__foot">
        <Actions />
      </div>
    </aside>
  );

  return <Behind preview={d.draft} overlay={<>{sheet}{d.layers}</>} />;
}
