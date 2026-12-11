import { ArrowDownIcon } from "@phosphor-icons/react/dist/csr/ArrowDown";
import { ArrowUpIcon } from "@phosphor-icons/react/dist/csr/ArrowUp";
import { CameraIcon } from "@phosphor-icons/react/dist/csr/Camera";
import { LockSimpleIcon } from "@phosphor-icons/react/dist/csr/LockSimple";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { useState } from "react";
import { Dialog } from "../../../src/components/ui/Dialog";
import { Menu, MenuItem } from "../../../src/components/ui/Menu";
import { CORNERS, SAMPLES, TEMPLATES, polaroid, resolveImage, type Mockup } from "./_data";
import { Actions, Behind, Fixed, useDraft } from "./_edit";
import { Picture, PolaroidForm } from "./_overlays";

export const meta = {
  title: "Edit image",
  viewport: "monitor",
  description: "Approved edit dialog: layers (mockup locked at the bottom, Polaroids above in paint order), the live preview, the selected layer's properties; Cancel or Save.",
};

type Sel = "mockup" | number;

export default function Frame() {
  return <EditDialog />;
}

/** The dialog, opened on `start` with layer `first` selected. */
export function EditDialog({ start, first = 0 }: { start?: Mockup; first?: Sel }) {
  const d = useDraft(start);
  const [sel, setSel] = useState<Sel>(first);
  const [menu, setMenu] = useState(false);
  const n = d.draft.overlays.length;
  const t = TEMPLATES[d.draft.template];
  // Top of the list paints last, as in a design tool.
  const order = d.draft.overlays.map((_, i) => i).reverse();

  return (
    <Behind
      overlay={
        <>
          <Dialog title="Edit image" onClose={() => {}} className="go-edit go-edit-b">
            <Fixed entry={d.draft} />
            <div className="go-b__body">
              <div className="go-b__layers" role="listbox" aria-label="Layers">
                <div className="go-b__layhead">
                  <span className="go-label">Layers</span>
                  <div className="relative ml-auto">
                    <button type="button" className="btn btn-secondary btn-sm" aria-expanded={menu} onClick={() => setMenu(!menu)}>
                      <PlusIcon weight="bold" aria-hidden="true" /> Add
                    </button>
                    {menu && (
                      <Menu className="absolute right-0 top-[calc(100%+4px)] z-20 w-[260px]">
                        <MenuItem
                          onClick={() => {
                            d.setOverlays([...d.draft.overlays, polaroid({ kind: "sample-photo", sample: d.draft.sample.id }, "bottom-right")]);
                            setSel(n);
                            setMenu(false);
                          }}
                        >
                          <span className="flex gap-2 items-start text-left">
                            <CameraIcon size={18} aria-hidden="true" className="mt-[2px] flex-none" />
                            <span>
                              <strong className="block">Polaroid</strong>
                              <span className="block text-2xs text-ink-soft whitespace-normal">One image on a tilted white card</span>
                            </span>
                          </span>
                        </MenuItem>
                      </Menu>
                    )}
                  </div>
                </div>
                {order.map((i) => {
                  const o = d.draft.overlays[i];
                  const r = resolveImage(o.image);
                  return (
                    <div key={i} role="option" aria-selected={sel === i} className={sel === i ? "go-b__layer go-b__layer--on" : "go-b__layer"}>
                      <button type="button" className="go-b__laypick" onClick={() => setSel(i)}>
                        <span className="go-row__thumb">{r.url && <img src={r.url} alt="" />}</span>
                        <span className="min-w-0 text-left">
                          <strong className="block text-sm">Polaroid</strong>
                          <span className="block text-2xs text-ink-soft truncate">{CORNERS.find((c) => c.value === o.corner)?.label}</span>
                        </span>
                      </button>
                      <button type="button" className="btn-icon go-row__btn" aria-label="Move up" disabled={i === n - 1} onClick={() => { d.move(i, i + 1); setSel(i + 1); }}>
                        <ArrowUpIcon aria-hidden="true" />
                      </button>
                      <button type="button" className="btn-icon go-row__btn" aria-label="Move down" disabled={i === 0} onClick={() => { d.move(i, i - 1); setSel(i - 1); }}>
                        <ArrowDownIcon aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
                <div role="option" aria-selected={sel === "mockup"} className={sel === "mockup" ? "go-b__layer go-b__layer--on go-b__layer--base" : "go-b__layer go-b__layer--base"}>
                  <button type="button" className="go-b__laypick" onClick={() => setSel("mockup")}>
                    <span className="go-row__thumb">
                      <img src={t.photo} alt="" />
                    </span>
                    <span className="min-w-0 text-left">
                      <strong className="block text-sm">Mockup</strong>
                      <span className="block text-2xs text-ink-soft truncate">
                        prints {d.draft.sample.id} · proof {d.draft.sample.proof}
                      </span>
                    </span>
                  </button>
                  <LockSimpleIcon className="mr-2 text-ink-faint" aria-label="Always at the bottom" />
                </div>
              </div>

              <div className="go-b__preview">
                <Picture entry={d.draft} />
              </div>

              <div className="go-b__props" aria-label="Properties">
                {sel === "mockup" ? (
                  <div className="go-form go-b__form">
                    <div className="go-field">
                      <span className="go-label">Template and colour</span>
                      <span className="text-sm text-ink-soft">
                        {d.draft.template} · {d.draft.colour}
                      </span>
                    </div>
                    <div className="go-field" role="radiogroup" aria-label="Sample">
                      <span className="go-label">Sample</span>
                      {SAMPLES.map((s) =>
                        s.proofs.length === 0 ? null : (
                          <div key={s.id} className="go-b__sample">
                            <span className="text-xs font-semibold">{s.label}</span>
                            <div className="flex gap-2">
                              {s.proofs.map((p, k) => {
                                const on = d.draft.sample.id === s.id && d.draft.sample.proof === p.id;
                                return (
                                  <button key={p.id} type="button" role="radio" aria-checked={on} className={on ? "go-b__proof go-b__proof--on" : "go-b__proof"} onClick={() => d.setSample(s.id, p.id)}>
                                    <img src={p.url} alt="" />
                                    <span>Proof {k + 1}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ),
                      )}
                      <span className="hint">Tank, Maple, Pickle and Ziggy have no proofs yet.</span>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="go-b__prophead">
                      <strong>Polaroid</strong>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm ml-auto"
                        onClick={() => {
                          d.setOverlays(d.draft.overlays.filter((_, j) => j !== sel));
                          setSel("mockup");
                        }}
                      >
                        <TrashIcon aria-hidden="true" /> Remove
                      </button>
                    </div>
                    <PolaroidForm
                      overlay={d.draft.overlays[sel]}
                      onChange={(o) => d.setOverlay(sel, o)}
                      onPickImage={() => d.setPicking(sel)}
                      sharesCorner={d.draft.overlays.some((o, j) => j !== sel && o.corner === d.draft.overlays[sel].corner)}
                    />
                  </>
                )}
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
