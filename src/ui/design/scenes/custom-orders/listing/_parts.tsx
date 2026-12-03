// Parts for the simplified Customisation tab, shared by the three variations: data, the
// editor head, the style reference uploader, the question editor, the models list, the
// design agent's sample run, and the proof mockup. Wording stays neutral (subject, sample
// photo) because the same tab will serve non-pet designs.
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { ImageSquareIcon } from "@phosphor-icons/react/dist/csr/ImageSquare";
import { ListBulletsIcon } from "@phosphor-icons/react/dist/csr/ListBullets";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { RobotIcon } from "@phosphor-icons/react/dist/csr/Robot";
import { TextTIcon } from "@phosphor-icons/react/dist/csr/TextT";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { UploadSimpleIcon } from "@phosphor-icons/react/dist/csr/UploadSimple";
import { useState, type ReactNode } from "react";
import { StatusTag } from "../../../../src/components/StatusTag";
import { MockupPicker } from "../../../components/_MockupPicker";
import { LISTING_COLOURS, LISTING_MOCKUP, MOCKUP_TEMPLATES, byReceipt, refs } from "../_fixtures";
import "../_listing.css";
import "./_le.css";

/* ---------- data ---------- */

export const LISTING = { name: "Western Pet Portrait Tee", saved: "Saved 2 mins ago" };

/** The style brief: only what makes this style this style. The design skill supplies the
 * rest (key colour, keeping the subject's likeness, no shirt, print area, lettering checks). */
export const BRIEF = `A vintage western woodcut badge of the {subject}, head and shoulders, wearing a tan cowboy hat and a red paisley bandana. Oval frame with a turquoise rope border and a horseshoe at the top, orange sunburst behind, desert mesas and saguaro cactus along the base. Bold dark linework with fine engraved hatching.

If {name} is given, it goes on a cream ribbon banner across the bottom in bold slab-serif capitals.`;

export const SKILL_COVERS = [
  "Flat key-colour background for the cutout",
  "Keeps the subject's own markings and eye colour",
  "Only the design: no shirt, person or scene",
  "Fits the print area",
  "Checks spelling, stray text and copied lettering",
];

export type QType = "photo" | "text" | "choice";
export type Question = { id: string; type: QType; text: string; required: boolean; max?: number; options?: string[]; fills: string };

export const QUESTIONS: Question[] = [
  { id: "q1", type: "photo", text: "Upload a clear photo of your pet's face", required: true, fills: "subject" },
  { id: "q2", type: "text", text: "Name on the shirt (optional, up to 12 letters)", required: false, max: 12, fills: "name" },
];

export const TYPE_LABEL: Record<QType, string> = { photo: "Photo upload", text: "Text", choice: "Choice" };

export type Model = { id: string; why: string; cost: number; secs: number };
export const ALL_MODELS: Model[] = [
  { id: "Nano Banana 2.1", why: "Follows the style reference closely", cost: 0.03, secs: 45 },
  { id: "GPT Image 2", why: "Keeps the subject's likeness best", cost: 0.05, secs: 70 },
  { id: "Seedream 4", why: "Fast, softer linework", cost: 0.03, secs: 30 },
];

const frenchie = byReceipt("4271093384");
const golden = byReceipt("4269902218");
const calico = byReceipt("4271240006");

export const SAMPLES = [
  { id: "s1", label: "Sample 1", name: null as string | null, photo: frenchie.photo, design: frenchie.candidates[0].image },
  { id: "s2", label: "Sample 2", name: "BISCUIT", photo: golden.photo, design: golden.candidates[0].image },
  { id: "s3", label: "Sample 3", name: "SIR WAFFLES", photo: calico.photo, design: calico.candidates[0].image, warning: "Stray letters in the corner after 2 tries" },
];

export const reference = refs.western;

/* ---------- head ---------- */

export function EditorHead() {
  return (
    <>
      <div className="page-head page-head--editor">
        <span className="page-head__crumb" data-route="custom-orders/listings" style={{ cursor: "pointer" }}>
          Listings
        </span>
        <span className="page-head__sep">/</span>
        <h1 className="page-head__title">{LISTING.name}</h1>
        <span className="tag tag-accent">Custom</span>
        <StatusTag status="dirty" />
        <span className="page-head__meta">
          <span className="page-head__saved">
            <span className="page-head__dot" aria-hidden="true" />
            {LISTING.saved}
          </span>
        </span>
        <div className="page-head__actions">
          <button type="button" className="btn btn-primary">
            Deploy changes &rarr;
          </button>
        </div>
      </div>
      <div className="tabs seg">
        <div className="seg-opt">Variants</div>
        <div className="seg-opt">Pricing</div>
        <div className="seg-opt">Listing Images</div>
        <div className="seg-opt">Listing Details</div>
        <div className="seg-opt seg-opt--on">Customisation</div>
      </div>
    </>
  );
}

/* ---------- style ---------- */

export function BriefField({ rows = 6 }: { rows?: number }) {
  return (
    <div className="field le-field">
      <label htmlFor="le-brief">Style brief</label>
      <textarea id="le-brief" className="le-brief" rows={rows} defaultValue={BRIEF} spellCheck={false} />
      <span className="le-help">
        Describe how this style looks. Use <code className="le-var">{"{subject}"}</code> for what's in the buyer's photo and{" "}
        <code className="le-var">{"{name}"}</code> for their text.
      </span>
    </div>
  );
}

export function SkillCovers({ compact = false }: { compact?: boolean }) {
  const [open, setOpen] = useState(!compact);
  return (
    <div className="le-skill">
      <button type="button" className="le-skill__head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <RobotIcon aria-hidden="true" />
        The design skill already handles the rest
        <span className="le-skill__more">{open ? "Hide" : "What's that?"}</span>
      </button>
      {open && (
        <ul className="le-skill__list">
          {SKILL_COVERS.map((c) => (
            <li key={c}>
              <CheckIcon weight="bold" aria-hidden="true" />
              {c}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Style reference with a visible way to upload or replace it. */
export function ReferenceUpload({ size = "md" }: { size?: "sm" | "md" }) {
  const [has, setHas] = useState(true);
  return (
    <div className={`le-ref le-ref--${size}`}>
      <span className="le-label">Style reference</span>
      {has ? (
        <div className="le-ref__filled">
          <img src={reference} alt="Style reference" />
          <div className="le-ref__side">
            <span className="le-ref__file">western-badge.webp</span>
            <span className="le-help">No lettering in the image. Describe lettering in the brief.</span>
            <div className="le-ref__btns">
              <button type="button" className="btn btn-secondary btn-sm">
                <UploadSimpleIcon aria-hidden="true" /> Replace
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setHas(false)}>
                Remove
              </button>
            </div>
          </div>
        </div>
      ) : (
        <button type="button" className="le-drop" onClick={() => setHas(true)}>
          <ImageSquareIcon aria-hidden="true" />
          <strong>Drop an image here or click to upload</strong>
          <span>PNG, JPG or WebP. One finished design in this style, with no lettering.</span>
        </button>
      )}
    </div>
  );
}

/* ---------- questions ---------- */

export const TYPE_ICON: Record<QType, ReactNode> = {
  photo: <UploadSimpleIcon aria-hidden="true" />,
  text: <TextTIcon aria-hidden="true" />,
  choice: <ListBulletsIcon aria-hidden="true" />,
};

/** Buyer questions with a working add/edit form (play mode). Etsy allows five, one upload.
 * Pass `list`/`onList` to share the list with other parts (the Add sample form reads it);
 * `startAdding` opens the add form straight away (harness only). */
export function QuestionsEditor({ startAdding = false, list: shared, onList }: { startAdding?: boolean; list?: Question[]; onList?: (q: Question[]) => void } = {}) {
  const [own, setOwn] = useState(QUESTIONS);
  const list = shared ?? own;
  const setList = onList ?? setOwn;
  const [editing, setEditing] = useState<string | null>(startAdding ? "new" : null);
  const hasPhoto = list.some((q) => q.type === "photo");
  const save = (q: Question) => {
    setList(list.some((x) => x.id === q.id) ? list.map((x) => (x.id === q.id ? q : x)) : [...list, q]);
    setEditing(null);
  };
  return (
    <div className="le-qs">
      <ol className="le-qlist">
        {list.map((q, i) =>
          editing === q.id ? (
            <li key={q.id}>
              <QuestionForm q={q} photoTaken={hasPhoto && q.type !== "photo"} onSave={save} onCancel={() => setEditing(null)} />
            </li>
          ) : (
            <li key={q.id} className="le-q">
              <span className="le-q__n co-num">{i + 1}</span>
              <span className="le-q__icon">{TYPE_ICON[q.type]}</span>
              <button type="button" className="le-q__body" onClick={() => setEditing(q.id)}>
                <span className="le-q__text">{q.text}</span>
                <span className="le-q__meta">
                  {TYPE_LABEL[q.type]}
                  {q.max ? ` · up to ${q.max}` : ""} · {q.required ? "Required" : "Optional"} · fills <code className="le-var">{`{${q.fills}}`}</code>
                </span>
              </button>
              <button type="button" className="le-icon-btn" aria-label={`Remove question ${i + 1}`} onClick={() => setList(list.filter((x) => x.id !== q.id))}>
                <TrashIcon aria-hidden="true" />
              </button>
            </li>
          ),
        )}
        {editing === "new" && (
          <li>
            <QuestionForm
              q={{ id: `q${list.length + 1}`, type: hasPhoto ? "text" : "photo", text: "", required: false, fills: "" }}
              photoTaken={hasPhoto}
              onSave={save}
              onCancel={() => setEditing(null)}
            />
          </li>
        )}
      </ol>
      {editing === null && (
        <div className="le-qs__foot">
          <button type="button" className="btn btn-ghost btn-sm" disabled={list.length >= 5} onClick={() => setEditing("new")}>
            <PlusIcon weight="bold" aria-hidden="true" /> Add question
          </button>
          <span className="le-help">{list.length} of 5 · Etsy allows one photo upload</span>
        </div>
      )}
    </div>
  );
}

export function QuestionForm({ q, photoTaken, onSave, onCancel }: { q: Question; photoTaken: boolean; onSave: (q: Question) => void; onCancel: () => void }) {
  const [d, setD] = useState<Question>({ ...q, options: q.options ?? ["", ""] });
  const set = (p: Partial<Question>) => setD({ ...d, ...p });
  return (
    <div className="le-qform">
      <div className="seg le-qform__types" role="radiogroup" aria-label="Question type">
        {(["photo", "text", "choice"] as QType[]).map((t) => (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={d.type === t}
            disabled={t === "photo" && photoTaken}
            title={t === "photo" && photoTaken ? "This listing already has its one photo upload" : undefined}
            className={d.type === t ? "seg-opt seg-opt--on" : "seg-opt"}
            onClick={() => set({ type: t })}
          >
            {TYPE_ICON[t]} {TYPE_LABEL[t]}
          </button>
        ))}
      </div>
      <div className="field le-field">
        <label htmlFor={`${d.id}-text`}>Question the buyer sees</label>
        <input id={`${d.id}-text`} className="input" value={d.text} placeholder={d.type === "photo" ? "Upload a clear photo of…" : d.type === "text" ? "Name on the shirt" : "Pick a background colour"} onChange={(e) => set({ text: e.target.value })} />
      </div>
      {d.type === "text" && (
        <div className="field le-field le-field--short">
          <label htmlFor={`${d.id}-max`}>Max characters</label>
          <input id={`${d.id}-max`} className="input" type="number" value={d.max ?? 20} onChange={(e) => set({ max: Number(e.target.value) })} />
        </div>
      )}
      {d.type === "choice" && (
        <div className="field le-field">
          <label>Options</label>
          {d.options!.map((o, i) => (
            <input key={i} className="input le-opt" value={o} placeholder={`Option ${i + 1}`} onChange={(e) => set({ options: d.options!.map((x, j) => (j === i ? e.target.value : x)) })} />
          ))}
          <button type="button" className="le-link" onClick={() => set({ options: [...d.options!, ""] })}>
            + Add option
          </button>
        </div>
      )}
      <div className="le-qform__row">
        <label className="le-check">
          <input type="checkbox" checked={d.required} onChange={(e) => set({ required: e.target.checked })} /> Required
        </label>
        <label className="le-qform__fills">
          Fills
          <span className="le-var-input">
            {"{"}
            <input className="input" value={d.fills} placeholder={d.type === "photo" ? "subject" : "name"} onChange={(e) => set({ fills: e.target.value.replace(/[^a-z_]/g, "") })} />
            {"}"}
          </span>
          <span className="le-help">in the style brief</span>
        </label>
      </div>
      <div className="le-qform__btns">
        <button type="button" className="btn btn-primary btn-sm" disabled={!d.text.trim()} onClick={() => onSave(d)}>
          Save question
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/* ---------- models ---------- */

export function ModelsEditor({ compact = false }: { compact?: boolean }) {
  const [ids, setIds] = useState(["Nano Banana 2.1", "GPT Image 2"]);
  const chosen = ids.map((id) => ALL_MODELS.find((m) => m.id === id)!);
  const cost = chosen.reduce((s, m) => s + m.cost, 0);
  const rest = ALL_MODELS.filter((m) => !ids.includes(m.id));
  return (
    <div className="le-models">
      {!compact && <p className="le-help le-models__lede">The design agent tries each model for every order and you pick the best.</p>}
      <ul className="le-mlist">
        {chosen.map((m) => (
          <li key={m.id} className="le-m">
            <span className="le-m__body">
              <span className="le-m__name">{m.id}</span>
              <span className="le-help">{m.why}</span>
            </span>
            <span className="le-m__cost co-num">${m.cost.toFixed(2)}</span>
            <button type="button" className="le-icon-btn" aria-label={`Remove ${m.id}`} disabled={ids.length === 1} onClick={() => setIds(ids.filter((x) => x !== m.id))}>
              <TrashIcon aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <div className="le-qs__foot">
        {rest.length > 0 && (
          <select className="input le-add-model" value="" onChange={(e) => e.target.value && setIds([...ids, e.target.value])} aria-label="Add a model">
            <option value="">+ Add model</option>
            {rest.map((m) => (
              <option key={m.id}>{m.id}</option>
            ))}
          </select>
        )}
        <span className="le-help co-num">About ${cost.toFixed(2)} per order</span>
      </div>
    </div>
  );
}

/* ---------- samples (design agent run) ---------- */

/** Sample previews: a run of the same design skill orders use, on sample photos. */
export function SampleRun({ cols = 3, big = false }: { cols?: number; big?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [ran, setRan] = useState("Today 10:42");
  const [maxGen, setMaxGen] = useState(6);
  const [maxCost, setMaxCost] = useState("0.50");
  const run = () => {
    setBusy(true);
    window.setTimeout(() => {
      setBusy(false);
      setRan("Just now");
    }, 1800);
  };
  return (
    <div className={big ? "le-run le-run--big" : "le-run"}>
      <div className="le-run__bar">
        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={run}>
          <PlayIcon weight="fill" aria-hidden="true" />
          {busy ? "Running…" : "Run samples"}
        </button>
        <label className="le-budget">
          Up to
          <input className="input co-num" type="number" value={maxGen} onChange={(e) => setMaxGen(Number(e.target.value))} aria-label="Max generations" />
          tries,
          <span className="le-budget__money">
            $<input className="input co-num" value={maxCost} onChange={(e) => setMaxCost(e.target.value)} aria-label="Max cost" />
          </span>
        </label>
        <span className="le-run__meta">
          {busy ? (
            <span className="co-state co-state--busy">
              <span className="co-state__dot" aria-hidden="true" />
              Design agent working…
            </span>
          ) : (
            <>
              Last run {ran} · $0.31 ·{" "}
              <a className="le-link" href="#t3-thread" title="Opens this run's T3 thread">
                Open agent session <ArrowSquareOutIcon aria-hidden="true" />
              </a>
            </>
          )}
        </span>
      </div>
      <div className="le-samples" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {SAMPLES.map((s) => (
          <figure key={s.id} className="le-sample">
            <div className="le-sample__art">
              <img className="le-sample__photo" src={s.photo} alt="" />
              <img src={s.design} alt={`${s.label} design`} style={busy ? { opacity: 0.25 } : undefined} />
            </div>
            <figcaption>
              <span className="le-sample__name">{s.label}</span>
              <span className="le-help">{s.name ? `Name: ${s.name}` : "No name"}</span>
              {s.warning && !busy && <span className="le-warn">{s.warning}</span>}
            </figcaption>
          </figure>
        ))}
        <button type="button" className="le-sample le-sample--add">
          <PlusIcon weight="bold" aria-hidden="true" />
          Add sample photo
        </button>
      </div>
    </div>
  );
}

/* ---------- proof mockup ---------- */

export function ProofMockup() {
  const [m, setM] = useState(LISTING_MOCKUP.Western);
  return (
    <MockupPicker
      templates={MOCKUP_TEMPLATES}
      colours={LISTING_COLOURS}
      artwork={SAMPLES[0].design}
      value={m}
      onChange={setM}
      scope="Every order on this listing starts from this. You can still adjust it on one order."
    />
  );
}

/** Small summary line for collapsed sections. */
export const SUMMARY = {
  style: "Western woodcut badge · reference set",
  questions: "2 questions · photo, name",
  models: "Nano Banana 2.1, GPT Image 2 · about $0.08 per order",
  mockup: "cc1717-folded · listing default",
  samples: "3 samples · 1 warning · last run today 10:42",
};
