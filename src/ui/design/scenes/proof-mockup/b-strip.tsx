import { CaretLeftIcon } from "@phosphor-icons/react/dist/csr/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { useRef, useState } from "react";
import { COLOURS, LABELS, PREVIEW_DESIGN, TEMPLATES, short } from "./_data";
import { Composite, Page, Row } from "./_page";

export const meta = {
  title: "B · Inline template strip",
  viewport: "monitor",
  description: "Every template as a proof thumbnail in one scrolling strip; a click picks it. Position opens inline under the strip only when asked.",
};

export default function Frame() {
  const [chosen, setChosen] = useState(TEMPLATES[0]);
  const [pills, setPills] = useState<string[]>([]);
  const [nudge, setNudge] = useState(0);
  const [adjusting, setAdjusting] = useState(false);
  const [colour, setColour] = useState("ivory");
  const strip = useRef<HTMLDivElement>(null);
  const shown = TEMPLATES.filter((t) => pills.every((p) => t.labels.includes(p)));
  const toggle = (p: string) => setPills(pills.includes(p) ? pills.filter((x) => x !== p) : [...pills, p]);
  const scroll = (d: number) => strip.current?.scrollBy({ left: d * 440, behavior: "smooth" });

  return (
    <Page
      template={chosen}
      nudge={nudge}
      mockupRow={
        <Row title="Proof mockup" help="The shirt photo each proof is shown on, in the colour each buyer ordered. Click one to use it." stack>
          <div className="pmb-bar">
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
            <span className="le-help pmb-count">
              {shown.length} of {TEMPLATES.length}
            </span>
          </div>
          <div className="pmb-rail">
            <div className="pmb-strip" ref={strip} role="radiogroup" aria-label="Proof mockup template">
              {shown.map((t) => {
                const on = t.name === chosen.name;
                return (
                  <button
                    key={t.name}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    className={`pmb-card${on ? " pmb-card--on" : ""}${t.colours < 8 ? " pmb-card--short" : ""}`}
                    onClick={() => {
                      setChosen(t);
                      setNudge(0);
                    }}
                  >
                    <Composite template={t} design={PREVIEW_DESIGN} nudge={on ? nudge : 0} />
                    <span className="pmb-card__name">{short(t.name)}</span>
                    {on ? (
                      <span className="pm-badge">
                        <CheckIcon size={11} weight="bold" /> Proof mockup
                      </span>
                    ) : (
                      t.colours < 8 && <span className="le-help">{t.colours} of 8 colours</span>
                    )}
                  </button>
                );
              })}
            </div>
            <button type="button" className="pmb-arrow pmb-arrow--l" aria-label="Scroll left" onClick={() => scroll(-1)}>
              <CaretLeftIcon size={14} />
            </button>
            <button type="button" className="pmb-arrow pmb-arrow--r" aria-label="Scroll right" onClick={() => scroll(1)}>
              <CaretRightIcon size={14} />
            </button>
          </div>
          <div className="pmb-chosen">
            <span>
              <strong>{short(chosen.name)}</strong>{" "}
              <span className="le-help">· {nudge === 0 ? "default position" : "position adjusted"}</span>
            </span>
            <button type="button" className="le-link" onClick={() => setAdjusting(!adjusting)}>
              {adjusting ? "Done adjusting" : "Adjust position"}
            </button>
          </div>
          {adjusting && (
            <div className="pmb-adjust">
              <Composite template={chosen} design={PREVIEW_DESIGN} nudge={nudge} />
              <div className="pmb-adjust__ctl">
                <span className="le-help">Drag the print on the photo to move it. Preview in:</span>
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
                <button type="button" className="le-link" style={{ alignSelf: "start" }} onClick={() => setNudge(0)}>
                  Reset position
                </button>
              </div>
            </div>
          )}
        </Row>
      }
    />
  );
}
