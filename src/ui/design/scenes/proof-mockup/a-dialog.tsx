import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useState } from "react";
import { COLOURS, LABELS, PREVIEW_DESIGN, TEMPLATES, short, type Template } from "./_data";
import { Composite, Page, Row } from "./_page";

export const meta = {
  title: "A · Summary row + picker dialog",
  viewport: "monitor",
  description: "Chosen. Summary row; Change opens a wide dialog. As built, the dialog holds the real MockupPicker rather than this grid.",
};

export default function Frame() {
  const [chosen, setChosen] = useState(TEMPLATES[0]);
  const [nudge, setNudge] = useState(0);
  const [open, setOpen] = useState(false);
  return (
    <Page
      template={chosen}
      nudge={nudge}
      mockupRow={
        <Row title="Proof mockup" help="The shirt photo each proof is shown on.">
          <div className="pma-sum">
            <Composite template={chosen} design={PREVIEW_DESIGN} nudge={nudge} size={132} />
            <div className="pma-sum__text">
              <span className="pm-name">{short(chosen.name)}</span>
              <span className="le-help">
                {chosen.colours === 8 ? "Photos in all 8 colours" : `Photos in ${chosen.colours} of 8 colours`} · shown
                in the colour each buyer ordered · {nudge === 0 ? "default position" : "position adjusted"}
              </span>
              <div className="pma-sum__btns">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(true)}>
                  Change mockup…
                </button>
              </div>
            </div>
          </div>
        </Row>
      }
      overlay={
        open && (
          <Dialog
            initial={chosen}
            initialNudge={nudge}
            onClose={() => setOpen(false)}
            onUse={(t, n) => {
              setChosen(t);
              setNudge(n);
              setOpen(false);
            }}
          />
        )
      }
    />
  );
}

function Dialog({
  initial,
  initialNudge,
  onClose,
  onUse,
}: {
  initial: Template;
  initialNudge: number;
  onClose: () => void;
  onUse: (t: Template, nudge: number) => void;
}) {
  const [pick, setPick] = useState(initial);
  const [pills, setPills] = useState<string[]>([]);
  const [colour, setColour] = useState("ivory");
  const [nudge, setNudge] = useState(initialNudge);
  const shown = TEMPLATES.filter((t) => pills.every((p) => t.labels.includes(p)));
  const toggle = (p: string) => setPills(pills.includes(p) ? pills.filter((x) => x !== p) : [...pills, p]);
  return (
    <div className="pma-scrim">
      <div className="pma-dialog" role="dialog" aria-label="Proof mockup">
        <div className="pma-dialog__head">
          <h2>Proof mockup</h2>
          <button type="button" className="le-icon-btn" aria-label="Close" onClick={onClose}>
            <XIcon size={18} />
          </button>
        </div>
        <div className="pma-dialog__body">
          <div className="pma-browse">
            <span className="pm-search">
              <MagnifyingGlassIcon size={14} /> Search or add a label…
            </span>
            <div className="pm-chips">
              {LABELS.map((l) => (
                <button key={l} type="button" className={pills.includes(l) ? "pm-chip pm-chip--on" : "pm-chip"} onClick={() => toggle(l)}>
                  {l}
                </button>
              ))}
              <span className="le-help" style={{ marginLeft: "auto" }}>
                {shown.length} of {TEMPLATES.length} templates
              </span>
            </div>
            <div className="pma-grid">
              {shown.map((t) => (
                <button
                  key={t.name}
                  type="button"
                  className={t.name === pick.name ? "pma-card pma-card--on" : "pma-card"}
                  onClick={() => {
                    setPick(t);
                    setNudge(0);
                  }}
                >
                  <Composite template={t} design={PREVIEW_DESIGN} />
                  <span className="pma-card__name">
                    {short(t.name)} {t.name === initial.name && <span className="pm-badge">Current</span>}
                  </span>
                  {t.colours < 8 && <span className="le-help">{t.colours} of 8 colours</span>}
                </button>
              ))}
            </div>
          </div>
          <div className="pma-preview">
            <Composite template={pick} design={PREVIEW_DESIGN} nudge={nudge} />
            <span className="pm-name">
              {short(pick.name)} · {colour}
            </span>
            <div className="pm-chips">
              {COLOURS.map((c) => (
                <button key={c} type="button" className={c === colour ? "pm-chip pm-chip--on" : "pm-chip"} onClick={() => setColour(c)}>
                  {c}
                </button>
              ))}
            </div>
            <label className="pm-adjust">
              Print size
              <input type="range" min={-0.2} max={0.3} step={0.05} value={nudge} onChange={(e) => setNudge(Number(e.target.value))} />
            </label>
            <span className="le-help">Drag the print on the photo to move it.</span>
          </div>
        </div>
        <div className="pma-dialog__foot">
          <span className="le-help">The same picker as an order's Mockup tool.</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => onUse(pick, nudge)}>
            Use this mockup
          </button>
        </div>
      </div>
    </div>
  );
}
