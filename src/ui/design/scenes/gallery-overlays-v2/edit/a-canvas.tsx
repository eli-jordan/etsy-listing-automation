import { ArrowDownIcon } from "@phosphor-icons/react/dist/csr/ArrowDown";
import { ArrowUpIcon } from "@phosphor-icons/react/dist/csr/ArrowUp";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useState } from "react";
import { Dialog } from "../../../../src/components/ui/Dialog";
import { ALL_PROOFS, CORNERS, polaroid, type Corner } from "../_data";
import { Actions, Behind, Fixed, useDraft } from "../_edit";
import { Picture, PolaroidForm } from "../_overlays";

export const meta = {
  title: "Edit dialog A · On the picture · v2",
  viewport: "monitor",
  description: "Direct manipulation: the picture fills the dialog, + hotspots in empty corners place a Polaroid, a popover holds its settings, proofs run below.",
};

export default function Frame() {
  const d = useDraft();
  const [sel, setSel] = useState<number | null>(0);
  const used = new Set(d.draft.overlays.map((o) => o.corner));
  const o = sel === null ? null : d.draft.overlays[sel];
  const place = (corner: Corner) => {
    d.setOverlays([...d.draft.overlays, polaroid({ kind: "sample-photo", sample: d.draft.sample.id }, corner)]);
    setSel(d.draft.overlays.length);
  };
  const label = (c: Corner) => CORNERS.find((x) => x.value === c)?.label ?? c;

  return (
    <Behind
      overlay={
        <>
          <Dialog title="Edit image" onClose={() => {}} className="go-edit go-edit-a">
            <Fixed entry={d.draft} />
            <div className="go-a__stage">
              <div className="go-a__pic">
                <Picture entry={d.draft} />
                {/* A hit area over each Polaroid, topmost last so it wins the click. */}
                {d.draft.overlays.map((x, i) => (
                  <button
                    key={i}
                    type="button"
                    className={`go-a__hit go-a__hit--${x.corner}${sel === i ? " go-a__hit--on" : ""}`}
                    aria-label={`Polaroid, ${label(x.corner).toLowerCase()}`}
                    onClick={() => setSel(sel === i ? null : i)}
                  />
                ))}
                {sel === null && CORNERS.filter((c) => !used.has(c.value)).map((c) => (
                  <button key={c.value} type="button" className={`go-a__spot go-a__spot--${c.value}`} onClick={() => place(c.value)}>
                    <PlusIcon weight="bold" aria-hidden="true" />
                    <span>Polaroid</span>
                  </button>
                ))}
                {o && sel !== null && (
                  <div className={`go-a__pop go-a__pop--${o.corner}`} role="group" aria-label="Polaroid settings">
                    <div className="go-a__pophead">
                      <strong className="text-sm">Polaroid · {label(o.corner).toLowerCase()}</strong>
                      {d.draft.overlays.length > 1 && (
                        <>
                          <button type="button" className="btn-icon go-row__btn" aria-label="Send back" disabled={sel === 0} onClick={() => { d.move(sel, sel - 1); setSel(sel - 1); }}>
                            <ArrowDownIcon aria-hidden="true" />
                          </button>
                          <button type="button" className="btn-icon go-row__btn" aria-label="Bring forward" disabled={sel === d.draft.overlays.length - 1} onClick={() => { d.move(sel, sel + 1); setSel(sel + 1); }}>
                            <ArrowUpIcon aria-hidden="true" />
                          </button>
                        </>
                      )}
                      <button type="button" className="btn-icon go-row__btn" aria-label="Remove this Polaroid" onClick={() => { d.setOverlays(d.draft.overlays.filter((_, j) => j !== sel)); setSel(null); }}>
                        <TrashIcon aria-hidden="true" />
                      </button>
                      <button type="button" className="btn-icon go-row__btn" aria-label="Close" onClick={() => setSel(null)}>
                        <XIcon aria-hidden="true" />
                      </button>
                    </div>
                    <PolaroidForm overlay={o} onChange={(n) => d.setOverlay(sel, n)} onPickImage={() => d.setPicking(sel)} />
                  </div>
                )}
              </div>
              <p className="hint m-0 text-center">{sel === null ? "Click + in a corner to place a Polaroid. Click a Polaroid to change it." : "Close the settings to place another Polaroid."}</p>
            </div>
            <div className="go-a__proofs" role="radiogroup" aria-label="Prints">
              <span className="go-label">Prints</span>
              <div className="go-a__strip">
                {ALL_PROOFS.map(({ sample, proof }) => {
                  const on = d.draft.sample.id === sample.id && d.draft.sample.proof === proof.id;
                  return (
                    <button
                      key={`${sample.id}/${proof.id}`}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      className={on ? "go-choice go-choice--on go-a__proof" : "go-choice go-a__proof"}
                      onClick={() => d.setSample(sample.id, proof.id)}
                    >
                      <span className="go-choice__face">
                        <img src={proof.url} alt="" />
                      </span>
                      <span className="go-choice__label">{sample.label.split(" (")[0]}</span>
                      <span className="go-choice__sub">
                        {sample.id} · {proof.id}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
            <Actions />
          </Dialog>
          {d.layers}
        </>
      }
    />
  );
}
