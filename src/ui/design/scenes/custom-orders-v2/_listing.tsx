// The Custom design section of the listing editor: its fixture and the pieces both
// the laptop and phone frames render (questions, candidate slots, garment, samples).
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { ArrowsSplitIcon } from "@phosphor-icons/react/dist/csr/ArrowsSplit";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { DotsSixVerticalIcon } from "@phosphor-icons/react/dist/csr/DotsSixVertical";
import { LockSimpleIcon } from "@phosphor-icons/react/dist/csr/LockSimple";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { TextTIcon } from "@phosphor-icons/react/dist/csr/TextT";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { UploadSimpleIcon } from "@phosphor-icons/react/dist/csr/UploadSimple";
import { byReceipt, refs } from "./_fixtures";
import "./_listing.css";

export const LISTING = {
  name: "Western Pet Portrait Tee",
  path: "listings/western-pet-portrait-tee/listing.yaml",
  saved: "Saved 2 mins ago",
  reference: refs.western,
  referenceFile: "references/western-badge-notext.webp",
};

export const PROMPT = `On a flat, solid magenta background (#FF00FF): a vintage western woodcut badge of the {pet} in the photo, head and shoulders, facing forward, wearing a tan cowboy hat and a red paisley bandana.

Keep the pet's own face: ear shape, markings, coat pattern and eye colour exactly as in the photo.

Oval frame with a turquoise rope border and a horseshoe at the top. Orange sunburst behind the pet, desert mesas and saguaro cactus along the base. Bold dark linework with fine engraved hatching, and a cream outline around the whole badge.

A cream ribbon banner across the bottom reads "{name}" in bold slab-serif capitals with a dark brown outline.

Colours: warm western palette of tan, rust, turquoise, burnt orange and cream. The pet keeps its real coat colours.

Only the badge: no shirt, no person, no scene outside the frame, no shadow. The background is flat solid magenta #FF00FF from edge to edge.`;

export const PROMPT_CHECKS = [
  "Key #FF00FF at start and end",
  "No shirt colour",
  "Keeps real coat colours",
];

type Question = {
  icon: "upload" | "text";
  instructions: string;
  kind: string;
  detail: string;
  required: boolean;
  variable: string;
};

export const QUESTIONS: Question[] = [
  {
    icon: "upload",
    instructions: "Upload a clear photo of your pet's face",
    kind: "Photo upload",
    detail: "unlabeled_upload · 1 photo",
    required: true,
    variable: "{pet}",
  },
  {
    icon: "text",
    instructions: "Name on the shirt (optional, up to 12 letters)",
    kind: "Text",
    detail: "Up to 12 characters",
    required: false,
    variable: "{name}",
  },
];

export const SLOTS = [
  { model: "Nano Banana 2.1", why: "Follows the style reference closely", time: "~45 s", cost: "$0.03" },
  { model: "GPT Image 2", why: "Keeps the pet's likeness best", time: "~70 s", cost: "$0.05" },
];

const frenchie = byReceipt("4271093384");
const golden = byReceipt("4269902218");
const calico = byReceipt("4271240006");

/** Three sample pets run through this listing's prompt (GPT Image 2 slot shown). */
export const SAMPLES = [
  { pet: "French bulldog", name: null as string | null, photo: frenchie.photo, design: frenchie.candidates[0].image, time: "71 s" },
  { pet: "Golden retriever", name: "BISCUIT", photo: golden.photo, design: golden.candidates[0].image, time: "69 s" },
  { pet: "Calico cat", name: "SIR WAFFLES", photo: calico.photo, design: calico.candidates[0].image, time: "70 s" },
];

export function Switch({ on, label }: { on: boolean; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className={on ? "switch switch--on" : "switch"}>
      <span className="switch__knob" />
    </button>
  );
}

export function PromptChecks() {
  return (
    <ul className="cl-checks">
      {PROMPT_CHECKS.map((c) => (
        <li key={c}>
          <CheckCircleIcon weight="fill" aria-hidden="true" />
          {c}
        </li>
      ))}
    </ul>
  );
}

export function VariableChips() {
  return (
    <span className="cl-vars">
      <span className="cl-var">{"{pet}"}</span>
      <span className="co-muted">from the photo</span>
      <span className="cl-var">{"{name}"}</span>
      <span className="co-muted">from question 2, dropped when blank</span>
    </span>
  );
}

export function QuestionList() {
  return (
    <>
      <ol className="cl-questions">
        {QUESTIONS.map((q, i) => (
          <li key={q.instructions} className="cl-question">
            <DotsSixVerticalIcon className="cl-question__grip" aria-hidden="true" />
            <span className="cl-question__icon" aria-hidden="true">
              {q.icon === "upload" ? <UploadSimpleIcon /> : <TextTIcon />}
            </span>
            <span className="cl-question__body">
              <span className="cl-question__text">{q.instructions}</span>
              <span className="cl-question__meta">
                {q.kind} · <span className="cl-mono">{q.detail}</span> · fills <span className="cl-var cl-var--sm">{q.variable}</span>
              </span>
            </span>
            <span className="cl-question__req">
              <span className="co-small co-muted">{q.required ? "Required" : "Optional"}</span>
              <Switch on={q.required} label={`Question ${i + 1} required`} />
            </span>
            <button type="button" className="cl-icon-btn" aria-label={`Remove question ${i + 1}`}>
              <TrashIcon />
            </button>
          </li>
        ))}
      </ol>
      <div className="cl-row-foot">
        <button type="button" className="btn btn-ghost cl-add">
          <PlusIcon weight="bold" /> Add question
        </button>
        <span className="co-small co-muted co-num">2 of 5 questions · 1 of 1 photo upload</span>
      </div>
    </>
  );
}

export function SlotList() {
  return (
    <>
      <ol className="cl-slots">
        {SLOTS.map((s, i) => (
          <li key={s.model} className="cl-slot">
            <span className="cl-slot__n co-num">{i + 1}</span>
            <span className="cl-slot__body">
              <select className="input cl-slot__model" defaultValue={s.model} aria-label={`Candidate ${i + 1} model`}>
                <option>Nano Banana 2.1</option>
                <option>GPT Image 2</option>
                <option>Seedream 4</option>
              </select>
              <span className="co-small co-muted">{s.why}</span>
            </span>
            <span className="cl-slot__cost co-num">
              {s.cost}
              <span className="co-muted">{s.time}</span>
            </span>
          </li>
        ))}
      </ol>
      <div className="cl-row-foot">
        <button type="button" className="btn btn-ghost cl-add">
          <PlusIcon weight="bold" /> Add candidate
        </button>
        <span className="co-small co-muted co-num">2 per order · ~$0.08 · ~70 s</span>
      </div>
      <div className="cl-route">
        <ArrowsSplitIcon className="cl-route__icon" aria-hidden="true" />
        <div title="If neither provider can run a model, the order shows Blocked. It never swaps to another model.">
          <strong>Kie first, Kittl if Kie is out of credits.</strong>{" "}
          <span className="co-muted">Blocked if neither can run it.</span>
          <div className="cl-route__balances co-num">
            <span>
              <span className="cl-dot cl-dot--ok" aria-hidden="true" />
              Kie $18.40 left
            </span>
            <span>
              <span className="cl-dot cl-dot--ok" aria-hidden="true" />
              Kittl 140 of 200 today
            </span>
          </div>
        </div>
      </div>
    </>
  );
}

export function GarmentFacts() {
  return (
    <dl className="cl-facts">
      <dt>Garment</dt>
      <dd>
        <span className="cl-locked">
          Comfort Colors 1717 · Monster Digital
          <LockSimpleIcon aria-label="Set by the garment profile" />
        </span>
        <span className="co-small co-muted">S to 3XL · 6 colours · from the garment profile</span>
        <a className="cl-link" href="#garment-profile">
          Open garment profile <ArrowSquareOutIcon aria-hidden="true" />
        </a>
      </dd>
      <dt>Processing</dt>
      <dd>
        <select className="input cl-select" defaultValue="custom" aria-label="Processing profile">
          <option value="custom">Custom 3-7 days</option>
          <option value="stock">Standard 1-3 days</option>
        </select>
        <span className="co-small co-muted">Room for a 24-hour proof, two revisions and production</span>
      </dd>
    </dl>
  );
}

/** Garment and processing as one quiet row (laptop). */
export function FulfilmentStrip() {
  return (
    <div className="cl-strip">
      <span className="cl-strip__label">Garment</span>
      <a className="cl-strip__value" href="#garment-profile" title="Open the garment profile">
        Comfort Colors 1717 · Monster Digital
        <ArrowSquareOutIcon aria-hidden="true" />
      </a>
      <LockSimpleIcon className="cl-strip__lock" aria-label="Set by the garment profile, not editable here" />
      <span className="cl-strip__gap" />
      <label className="cl-strip__label" htmlFor="cl-processing">
        Processing
      </label>
      <select id="cl-processing" className="input cl-select cl-strip__select" defaultValue="custom">
        <option value="custom">Custom 3-7 days</option>
        <option value="stock">Standard 1-3 days</option>
      </select>
    </div>
  );
}

export function SampleCard({ s }: { s: (typeof SAMPLES)[number] }) {
  return (
    <figure className="cl-sample">
      <div className="co-candidate__art cl-sample__art">
        <img className="cl-sample__photo" src={s.photo} alt="" />
        <img src={s.design} alt={`Sample design: ${s.pet}${s.name ? ` named ${s.name}` : ""}`} />
      </div>
      <figcaption className="cl-sample__cap">
        <span>
          <span className="cl-sample__name">{s.pet}</span>
          <span className="cl-sample__sub co-num">
            {s.name ? `“${s.name}”` : "No name given"}
          </span>
        </span>
      </figcaption>
    </figure>
  );
}
