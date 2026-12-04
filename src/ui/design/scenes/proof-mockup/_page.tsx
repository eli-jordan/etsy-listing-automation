// The Customisation tab as it is today, minus the proof mockup row: each direction passes its
// own proof mockup row (or none) and anything it adds to the Samples dock. The samples'
// mockups follow the chosen template, so a pick shows on real proofs.
import { ImageIcon } from "@phosphor-icons/react/dist/csr/Image";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { TextTIcon } from "@phosphor-icons/react/dist/csr/TextT";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { useState, type CSSProperties, type ReactNode } from "react";
import "../../../src/pages/editor/customisation/customisation.css";
import { refWestern, SAMPLES, type Template } from "./_data";
import "./_pm.css";

/** A design printed on a template photo, at the template's print box. */
export function Composite({
  template,
  design,
  size,
  nudge = 0,
  className = "",
  style,
}: {
  template: Template;
  design: string;
  size?: number;
  /** Prototype stand-in for a saved position: scales the print a little. */
  nudge?: number;
  className?: string;
  style?: CSSProperties;
}) {
  const [x, y, w] = template.box;
  const scale = 1 + nudge;
  return (
    <span className={`pm-comp ${className}`} style={{ width: size, height: size, ...style }}>
      <img src={template.photo} alt="" />
      <img
        className="pm-comp__art"
        src={design}
        alt=""
        style={{ left: `${(x - (w * (scale - 1)) / 2) * 100}%`, top: `${y * 100}%`, width: `${w * scale * 100}%` }}
      />
    </span>
  );
}

export function Row({ title, help, stack, children }: { title: string; help: string; stack?: boolean; children: ReactNode }) {
  return (
    <section className={stack ? "lse-row lse-row--stack" : "lse-row"} aria-label={title}>
      <div className="lse-row__label">
        <span className="lse-row__title">{title}</span>
        <span className="le-help">{help}</span>
      </div>
      <div className="lse-row__body">{children}</div>
    </section>
  );
}

export function Page({
  template,
  nudge = 0,
  mockupRow,
  dockTop,
  overlay,
}: {
  template: Template;
  nudge?: number;
  /** The Outputs row for the proof mockup, or null when the direction moves it. */
  mockupRow: ReactNode;
  /** Extra controls at the top of the Samples dock. */
  dockTop?: ReactNode;
  /** A dialog or sheet over the page. */
  overlay?: ReactNode;
}) {
  const [selected, setSelected] = useState("s1");
  const sample = SAMPLES.find((s) => s.id === selected) ?? SAMPLES[0];
  return (
    <div className="pm-app">
      <aside className="pm-side">
        <strong className="pm-brand">Listings</strong>
        {["Dashboard", "Listings", "Custom orders", "Batches", "Listing Templates", "Mockup Templates"].map((n) => (
          <span key={n} className={n === "Listings" ? "pm-nav pm-nav--on" : "pm-nav"}>
            {n}
          </span>
        ))}
      </aside>
      <main className="pm-main">
        <header className="pm-head">
          <span className="pm-crumb">
            Listings / <strong>foo</strong> <span className="pm-pill">Custom</span>{" "}
            <span className="pm-pill">Draft</span>
          </span>
          <span className="btn btn-primary btn-sm">Deploy changes →</span>
        </header>
        <nav className="pm-tabs">
          {["Variants", "Pricing", "Listing Images", "Listing Details", "Customisation", "Buyer messages"].map((n) => (
            <span key={n} className={n === "Customisation" ? "pm-tab pm-tab--on" : "pm-tab"}>
              {n}
            </span>
          ))}
        </nav>

        <div className="lse">
          <div className="lse-sheet">
            <div className="lse-group">
              <h2>Inputs</h2>
              <span className="le-help">What every order starts from</span>
            </div>
            <Row title="Buyer questions" help="What the buyer fills in on Etsy.">
              <div className="pm-qs">
                <span className="pm-q">
                  <ImageIcon size={16} /> <b>pet photo</b>
                  <span className="le-help">Photo upload · Required · fills {"{subject}"}</span>
                </span>
                <span className="pm-q">
                  <TextTIcon size={16} /> <b>pet name</b>
                  <span className="le-help">Text · Optional · fills {"{name}"}</span>
                </span>
                <span className="le-link">
                  <PlusIcon size={14} /> Add question
                </span>
              </div>
            </Row>
            <Row title="Style" help="A reference image and a short brief. The design skill handles the rest.">
              <div className="pm-style">
                <img src={refWestern} alt="" />
                <div>
                  <strong>style-reference.png</strong>
                  <p className="le-help">No lettering in the image. Describe lettering in the brief.</p>
                  <div className="pm-brief">
                    Generate a tshirt design, that copies the style from the style reference. The face of the pet in
                    the output should be replaced with the pet in {"{subject}"}…
                  </div>
                </div>
              </div>
            </Row>

            <div className="lse-group">
              <h2>Outputs</h2>
              <span className="le-help">What every order gets</span>
            </div>
            <Row title="Proofs per order" help="The proofs you pick from, and which model makes each.">
              <div className="pm-slots">
                <span className="pm-slot">
                  Nano Banana 2.1 <span className="le-help">$0.03</span> <TrashIcon size={14} />
                </span>
                <span className="pm-slot">
                  GPT Image 2 <span className="le-help">$0.05</span> <TrashIcon size={14} />
                </span>
                <span className="le-link">
                  <PlusIcon size={14} /> Add proof
                </span>
              </div>
            </Row>
            {mockupRow}
          </div>

          <aside className="lse-dock pm-dock" aria-label="Samples">
            <div className="lse-dock__head">
              <h2>Samples</h2>
              <span className="btn btn-secondary btn-sm">
                <PlayIcon size={12} weight="fill" /> Generate
              </span>
              <span className="le-link">Agent session</span>
            </div>
            {dockTop}
            <div className="pm-answers">
              <span className="le-help">pet photo</span>
              <img src={sample.pet} alt="" />
              <span className="le-help">pet name</span>
              <strong>{sample.name}</strong>
            </div>
            <div className="pm-proofs">
              {sample.proofs.map((p) => (
                <figure key={p.model}>
                  <span className="pm-pair">
                    <img className="pm-art" src={p.design} alt="" />
                    <Composite template={template} design={p.design} nudge={nudge} className="pm-pair__mock" />
                  </span>
                  <figcaption className="le-help">{p.model}</figcaption>
                </figure>
              ))}
            </div>
            <div className="pm-strip">
              {SAMPLES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={s.id === selected ? "pm-thumb pm-thumb--on" : "pm-thumb"}
                  onClick={() => setSelected(s.id)}
                >
                  <img src={s.proofs[0].design} alt="" />
                  <span>{s.label}</span>
                </button>
              ))}
              <span className="pm-thumb pm-thumb--add">
                <PlusIcon size={18} />
                <span>Add sample</span>
              </span>
            </div>
          </aside>
        </div>
      </main>
      {overlay}
    </div>
  );
}
