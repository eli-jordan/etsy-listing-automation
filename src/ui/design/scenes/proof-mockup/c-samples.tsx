import { ArrowsOutCardinalIcon } from "@phosphor-icons/react/dist/csr/ArrowsOutCardinal";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { useState } from "react";
import { LABELS, SAMPLES, TEMPLATES, short, type Template } from "./_data";
import { Composite, Page, Row } from "./_page";

export const meta = {
  title: "C · Chosen from the samples",
  viewport: "monitor",
  description: "The proof mockup moves into the Samples dock: a 'Proofs shown on' picker whose grid previews the sample's own proof; the setup keeps a one-line pointer.",
};

export default function Frame() {
  const [chosen, setChosen] = useState(TEMPLATES[0]);
  const [open, setOpen] = useState(false);
  const [nudge, setNudge] = useState(0);
  return (
    <Page
      template={chosen}
      nudge={nudge}
      mockupRow={
        <Row title="Proof mockup" help="The shirt photo each proof is shown on.">
          <div className="pmc-pointer">
            <Composite template={chosen} design={SAMPLES[0].proofs[0].design} nudge={nudge} />
            <span>
              <span className="pm-name">{short(chosen.name)}</span>
              <br />
              <button type="button" className="le-link" onClick={() => setOpen(true)}>
                Change it beside the samples →
              </button>
            </span>
          </div>
        </Row>
      }
      dockTop={
        <div className="pmc-on">
          <button
            type="button"
            className={open ? "pmc-trigger pmc-trigger--open" : "pmc-trigger"}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            <Composite template={chosen} design={SAMPLES[0].proofs[0].design} nudge={nudge} />
            <span className="pmc-trigger__text">
              <span className="le-help">Proofs shown on</span>
              <span className="pm-name">{short(chosen.name)}</span>
            </span>
            <CaretDownIcon size={14} />
          </button>
          {open && (
            <Popover
              chosen={chosen}
              nudge={nudge}
              onNudge={setNudge}
              onPick={(t) => {
                setChosen(t);
                setNudge(0);
              }}
              onClose={() => setOpen(false)}
            />
          )}
        </div>
      }
    />
  );
}

function Popover({
  chosen,
  nudge,
  onNudge,
  onPick,
  onClose,
}: {
  chosen: Template;
  nudge: number;
  onNudge: (n: number) => void;
  onPick: (t: Template) => void;
  onClose: () => void;
}) {
  const [pills, setPills] = useState<string[]>([]);
  const [adjusting, setAdjusting] = useState(false);
  const shown = TEMPLATES.filter((t) => pills.every((p) => t.labels.includes(p)));
  const toggle = (p: string) => setPills(pills.includes(p) ? pills.filter((x) => x !== p) : [...pills, p]);
  const design = SAMPLES[0].proofs[0].design;
  return (
    <div className="pmc-pop" role="dialog" aria-label="Proof mockup">
      <span className="pm-search">
        <MagnifyingGlassIcon size={14} /> Search templates…
      </span>
      <div className="pm-chips">
        {LABELS.map((l) => (
          <button key={l} type="button" className={pills.includes(l) ? "pm-chip pm-chip--on" : "pm-chip"} onClick={() => toggle(l)}>
            {l}
          </button>
        ))}
      </div>
      {adjusting ? (
        <div className="pmb-adjust__ctl">
          <Composite template={chosen} design={design} nudge={nudge} style={{ width: "100%" }} />
          <span className="le-help">Drag the print to move it, on Pug's proof.</span>
          <label className="pm-adjust">
            Print size
            <input type="range" min={-0.2} max={0.3} step={0.05} value={nudge} onChange={(e) => onNudge(Number(e.target.value))} />
          </label>
        </div>
      ) : (
        <div className="pmc-grid">
          {shown.map((t) => {
            const on = t.name === chosen.name;
            return (
              <button
                key={t.name}
                type="button"
                className={on ? "pmc-card pmc-card--on" : "pmc-card"}
                title={`${short(t.name)}${t.colours < 8 ? ` · ${t.colours} of 8 colours` : ""}`}
                onClick={() => onPick(t)}
              >
                <Composite template={t} design={design} nudge={on ? nudge : 0} />
                {on && (
                  <span className="pmc-card__tick">
                    <CheckIcon size={12} weight="bold" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
      <div className="pmc-pop__foot">
        <button type="button" className="le-link" onClick={() => setAdjusting(!adjusting)}>
          <ArrowsOutCardinalIcon size={14} /> {adjusting ? "Back to templates" : "Adjust position"}
        </button>
        <span className="le-help">Every sample updates as you pick.</span>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  );
}
