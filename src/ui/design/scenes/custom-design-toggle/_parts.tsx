import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { ImageIcon } from "@phosphor-icons/react/dist/csr/Image";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { StarIcon } from "@phosphor-icons/react/dist/csr/Star";
import { UserFocusIcon } from "@phosphor-icons/react/dist/csr/UserFocus";
import type { ReactNode } from "react";
import { ArtworkStrip } from "../../../src/pages/editor/ArtworkStrip";
import { type Colour, type Sample, STYLE_REFERENCE, STYLE_REFERENCE_FILE } from "./_fixtures";
import { Shirt } from "./_Shirt";

/* ── Shared ──────────────────────────────────────────────────────────────── */

/** The app's real design strip on a listing with no design chosen yet. */
export function EmptyStrip({ colours = [], profile = "" }: { colours?: string[]; profile?: string }) {
  return (
    <ArtworkStrip
      design={{}}
      colours={colours}
      garmentProfile={profile}
      open={null}
      onOpen={() => {}}
      onChange={() => {}}
      onPreview={() => {}}
    />
  );
}

/** The stage before a garment profile is picked, as the real Variants tab words it. */
export function NoProfileStage() {
  return (
    <div className="image-placeholder">
      <span>Pick a garment profile to preview its colours.</span>
    </div>
  );
}

export function SampleStage({ colour, sample, proof = 1 }: { colour: Colour; sample: Sample; proof?: number }) {
  return (
    <>
      <Shirt
        colour={colour.swatch}
        artwork={sample.proofs[proof]?.image ?? null}
        label={`${colour.name} on the preview template, printing the ${sample.label} sample`}
      />
      <span className="cdt-stage__tag">Sample · {sample.label}</span>
    </>
  );
}

function Counts({ style, questions, samples }: { style: boolean; questions: number; samples: number }) {
  return (
    <ul className="cdt-counts">
      <li className={style ? "" : "cdt-counts__todo"}>{style ? `Style: ${STYLE_REFERENCE_FILE}` : "Style not set"}</li>
      <li className={questions > 0 ? "" : "cdt-counts__todo"}>
        {questions === 0 ? "No buyer questions" : `${questions} buyer ${questions === 1 ? "question" : "questions"}`}
      </li>
      <li>{samples === 0 ? "No samples yet" : `${samples} samples`}</li>
    </ul>
  );
}

/* ── Variation 1: a mode switch in place of the picker ──────────────────── */

export function SourceSwitch({ custom, children }: { custom: boolean; children: ReactNode }) {
  return (
    <section className="cdt-source" aria-label="Design">
      <div className="cdt-source__head">
        <span className="cdt-source__label">Design</span>
        <div className="cdt-seg" role="radiogroup" aria-label="Where the design comes from">
          <button type="button" role="radio" aria-checked={!custom} className={custom ? "cdt-seg__opt" : "cdt-seg__opt cdt-seg__opt--on"}>
            <ImageIcon weight="bold" aria-hidden="true" />
            One design file
          </button>
          <button type="button" role="radio" aria-checked={custom} className={custom ? "cdt-seg__opt cdt-seg__opt--on" : "cdt-seg__opt"}>
            <UserFocusIcon weight="bold" aria-hidden="true" />
            Designed per order
          </button>
        </div>
        <span className="cdt-source__hint">
          {custom
            ? "The buyer sends a photo on Etsy. Each order gets its own design, and you pick the proof."
            : "Every order prints the file you choose here."}
        </span>
      </div>
      {children}
    </section>
  );
}

/** What stands where the picker was once the listing designs per order. */
export function CustomSummary({
  style,
  questions,
  samples,
}: {
  style: boolean;
  questions: number;
  samples: number;
}) {
  return (
    <div className="design-strip__card cdt-summary">
      <span className={style ? "cdt-summary__thumb" : "cdt-summary__thumb cdt-summary__thumb--empty"}>
        {style ? <img src={STYLE_REFERENCE} alt="" /> : <UserFocusIcon size={26} aria-hidden="true" />}
      </span>
      <div className="cdt-summary__text">
        <div className="design-row__title">For every order</div>
        <div className="design-row__name">{style ? "Western pet badge, from the buyer's photo" : "A design made from the buyer's photo"}</div>
        <Counts style={style} questions={questions} samples={samples} />
      </div>
      <button type="button" className={style ? "btn-like btn-sm" : "btn-like btn-like--primary btn-sm"}>
        {style ? "Edit in Customisation" : "Set up in Customisation"} <ArrowRightIcon weight="bold" aria-hidden="true" />
      </button>
    </div>
  );
}

/** Sample chips under the stage: pick which sample this preview prints. */
export function SampleChips({ samples, selected, proof = 1 }: { samples: Sample[]; selected: string | null; proof?: number }) {
  const chosen = samples.find((s) => s.id === selected);
  return (
    <div className="cdt-chips">
      <div className="cdt-chips__head">
        <span className="cdt-chips__title">Preview with</span>
        {chosen !== undefined && (
          <div className="cdt-seg cdt-seg--sm" role="radiogroup" aria-label="Proof">
            {chosen.proofs.map((p, i) => (
              <button key={p.model} type="button" role="radio" aria-checked={i === proof} className={i === proof ? "cdt-seg__opt cdt-seg__opt--on" : "cdt-seg__opt"}>
                {p.model}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="cdt-chips__row" role="radiogroup" aria-label="Sample">
        {samples.map((s) => (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={s.id === selected}
            className={s.id === selected ? "cdt-sample cdt-sample--on" : "cdt-sample"}
          >
            <span className="cdt-sample__img">
              <img src={s.proofs[proof]?.image} alt="" />
            </span>
            <span className="cdt-sample__label">{s.label}</span>
          </button>
        ))}
        <button type="button" className="cdt-sample cdt-sample--add">
          <span className="cdt-sample__img">
            <PlusIcon size={20} aria-hidden="true" />
          </span>
          <span className="cdt-sample__label">Add sample</span>
        </button>
      </div>
      <p className="cdt-note">
        {samples.length === 0
          ? "A sample is a pretend order: a pet photo and a name, made into proofs on the Customisation tab. The preview prints one once you have it."
          : "Only this preview changes. Buyers see your listing photos; each order prints its own design."}
      </p>
    </div>
  );
}

/* ── Variation 2: a switch on the design strip ──────────────────────────── */

export function StripToggle({ on, children }: { on: boolean; children: ReactNode }) {
  return (
    <section className="cdt-strip" aria-label="Design">
      <div className="cdt-strip__head">
        <span className="section-label">Design</span>
        <label className="cdt-toggle">
          <button type="button" role="switch" aria-checked={on} className={on ? "switch switch--on" : "switch"}>
            <span className="switch__knob" />
          </button>
          <span className="cdt-toggle__text">
            <strong>Custom design per order</strong>
            <span>Buyers send a photo. No design file to choose.</span>
          </span>
        </label>
      </div>
      {children}
    </section>
  );
}

/** The picker folded to one line while the switch is on. */
export function FoldedStrip() {
  return (
    <div className="design-strip__card cdt-folded">
      <UserFocusIcon size={22} weight="bold" aria-hidden="true" className="cdt-folded__icon" />
      <span className="cdt-folded__text">
        <strong>Each buyer&rsquo;s photo becomes their design.</strong> The style, the buyer questions and the samples are on the Customisation tab.
      </span>
      <button type="button" className="btn-like btn-sm">
        Open Customisation <ArrowRightIcon weight="bold" aria-hidden="true" />
      </button>
    </div>
  );
}

/** The card under the stage: which sample the preview prints, from a menu. */
export function SampleMenuCard({ colour, sample, samples, proof = 1 }: { colour: Colour; sample: Sample; samples: Sample[]; proof?: number }) {
  return (
    <div className="ma-prints">
      <span className="ma-prints__thumb" style={{ background: colour.swatch }}>
        <img src={sample.proofs[proof]?.image} alt="" />
      </span>
      <div className="ma-prints__text">
        <div className="ma-prints__title">
          {cap(colour.name)} previews the {sample.label} sample
        </div>
        <div className="ma-prints__why">
          A pretend order from the Customisation tab. Real orders print the design made for them.
        </div>
        <div className="ma-prints__note">Listing Images mock up this sample too.</div>
      </div>
      <div className="ma-prints__actions">
        <label className="cdt-menu">
          <span className="cdt-menu__label">Preview sample</span>
          <select className="input" defaultValue={`${sample.id}:${proof}`}>
            {samples.flatMap((s) =>
              s.proofs.map((p, i) => (
                <option key={`${s.id}:${i}`} value={`${s.id}:${i}`}>
                  {s.label} · {p.model}
                </option>
              )),
            )}
          </select>
        </label>
      </div>
    </div>
  );
}

export function StyleReferenceCard() {
  return (
    <div className="ma-prints">
      <span className="ma-prints__thumb cdt-thumb--plain">
        <img src={STYLE_REFERENCE} alt="" />
      </span>
      <div className="ma-prints__text">
        <div className="ma-prints__title">No samples yet: showing the style reference</div>
        <div className="ma-prints__why">
          It sets the look, not a design anyone gets. Add a sample to see a real proof on each colour.
        </div>
      </div>
      <div className="ma-prints__actions">
        <button type="button" className="btn-like btn-like--primary btn-sm ma-btn">
          Add a sample
        </button>
      </div>
    </div>
  );
}

/** What the strip says after the switch goes off on a listing that had a setup. */
export function KeptNotice() {
  return (
    <div className="cdt-kept" role="status">
      <span>
        <strong>Custom design is off.</strong> The style, 2 buyer questions and 3 samples are kept. Switch it back on to use them.
      </span>
      <button type="button" className="btn-like btn-like--ghost btn-sm">
        Delete them
      </button>
    </div>
  );
}

/* ── Variation 3: the kind is chosen first ──────────────────────────────── */

export function KindChooser() {
  return (
    <section className="cdt-chooser" aria-labelledby="cdt-chooser-title">
      <h2 id="cdt-chooser-title" className="cdt-chooser__title">
        What does this listing print?
      </h2>
      <p className="cdt-chooser__lead">Pick one to start. You can change it until the listing is first deployed.</p>
      <div className="cdt-chooser__options">
        <button type="button" className="cdt-option">
          <span className="cdt-option__icon">
            <ImageIcon size={26} aria-hidden="true" />
          </span>
          <span className="cdt-option__title">A finished design</span>
          <span className="cdt-option__body">Choose a PNG from your designs. Every order prints that file.</span>
          <span className="cdt-option__next">Next: pick the design, garment and colours</span>
        </button>
        <button type="button" className="cdt-option">
          <span className="cdt-option__icon">
            <UserFocusIcon size={26} aria-hidden="true" />
          </span>
          <span className="cdt-option__title">A design per order</span>
          <span className="cdt-option__body">The buyer sends a photo on Etsy. You send a proof, and it prints once they approve.</span>
          <span className="cdt-option__next">Next: the style, buyer questions and samples</span>
        </button>
      </div>
    </section>
  );
}

/** The line that stands in for the picker on a custom listing, with the way back. */
export function KindLine({ locked = false }: { locked?: boolean }) {
  return (
    <div className="cdt-kindline">
      <UserFocusIcon size={18} weight="bold" aria-hidden="true" />
      <span>
        <strong>Designed per order.</strong> No design file: each order&rsquo;s design is made from the buyer&rsquo;s photo.
      </span>
      {locked ? (
        <span className="cdt-kindline__locked">Deployed as a custom listing, so it stays one</span>
      ) : (
        <button type="button" className="cdt-kindline__change">
          Change <CaretDownIcon weight="bold" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function StarredCard({ colour, sample, samples }: { colour: Colour; sample: Sample; samples: Sample[] }) {
  return (
    <div className="ma-prints">
      <span className="ma-prints__thumb" style={{ background: colour.swatch }}>
        <img src={sample.proofs[1]?.image} alt="" />
      </span>
      <div className="ma-prints__text">
        <div className="ma-prints__title">
          {cap(colour.name)} previews {sample.label}, your preview sample
        </div>
        <div className="ma-prints__why">
          Starred on the Customisation tab. Variants, Listing Images and the deploy check all use it.
        </div>
        <div className="cdt-stars" aria-label="Samples">
          {samples.map((s) => (
            <span key={s.id} className={s.id === sample.id ? "cdt-star cdt-star--on" : "cdt-star"} title={s.label}>
              <img src={s.proofs[1]?.image} alt={s.label} />
              {s.id === sample.id && <StarIcon weight="fill" aria-hidden="true" className="cdt-star__mark" />}
            </span>
          ))}
        </div>
      </div>
      <div className="ma-prints__actions">
        <button type="button" className="btn-like btn-sm ma-btn">
          Star another sample
        </button>
      </div>
    </div>
  );
}

export function NoSampleCard() {
  return (
    <div className="ma-prints">
      <span className="ma-prints__thumb ma-tile--empty" />
      <div className="ma-prints__text">
        <div className="ma-prints__title">No preview sample yet</div>
        <div className="ma-prints__why">
          Add a sample on the Customisation tab: a pet photo and a name, made into proofs. The first one you make is starred for previews.
        </div>
      </div>
      <div className="ma-prints__actions">
        <button type="button" className="btn-like btn-like--primary btn-sm ma-btn">
          Add a sample
        </button>
      </div>
    </div>
  );
}

export function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
