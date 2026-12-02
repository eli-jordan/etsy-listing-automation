// Round 2 parts for the Customisation tab: one shared setup state (questions, proofs per
// order, proof mockup, samples) so the Add sample form always asks every current question,
// plus the proofs editor, the compact sample strip, the selected sample's detail, and the
// Add sample form. The three layouts (d/e/f) only arrange these.
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { UploadSimpleIcon } from "@phosphor-icons/react/dist/csr/UploadSimple";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { createContext, useContext, useState, type ReactNode } from "react";
import { Lightbox, type LightboxItem } from "../../../../src/components/Lightbox";
import { poseTransform } from "../../template-positions/_geometry";
import { MockupComposite, MockupPicker, type MockupChoice } from "../_snapshot/_MockupPicker";
import { LISTING_COLOURS, LISTING_MOCKUP, MOCKUP_TEMPLATES } from "../_fixtures";
import { ALL_MODELS, QUESTIONS, QuestionsEditor as QuestionsList, TYPE_ICON, type Question } from "./_parts";
import { INITIAL_SAMPLES, INLINE, RUN_RESULT, SHIRT_INLINE, UPLOAD_PHOTO, type Sample } from "./_data";
import "./_le.css";

/* ---------- shared state ---------- */

function useSetupState(init: { adding?: boolean; selected?: string }) {
  const [questions, setQuestions] = useState<Question[]>(QUESTIONS);
  const [slots, setSlots] = useState<string[]>(["Nano Banana 2.1", "GPT Image 2"]);
  const [mockup, setMockup] = useState<MockupChoice>(LISTING_MOCKUP.Western);
  const [samples, setSamples] = useState<Sample[]>(INITIAL_SAMPLES);
  const [selected, setSelected] = useState<string>(init.selected ?? "s2");
  /** The Add sample (or Edit sample) form: null when closed. */
  const [draft, setDraft] = useState<Sample | null>(init.adding ? blankSample(INITIAL_SAMPLES.length + 1) : null);
  const [busy, setBusy] = useState(false);
  const [lastRun, setLastRun] = useState("today 10:42");
  const [maxTries, setMaxTries] = useState(8);
  const [maxCost, setMaxCost] = useState("0.60");

  const saveDraft = (s: Sample) => {
    const exists = samples.some((x) => x.id === s.id);
    setSamples(exists ? samples.map((x) => (x.id === s.id ? { ...s, proofs: [] } : x)) : [...samples, s]);
    setSelected(s.id);
    setDraft(null);
  };
  const removeSample = (id: string) => {
    const rest = samples.filter((x) => x.id !== id);
    setSamples(rest);
    if (selected === id && rest[0]) setSelected(rest[0].id);
  };
  /** A fake design agent run over every sample: the proofs follow the current slots. */
  const run = () => {
    setBusy(true);
    window.setTimeout(() => {
      const photoQ = questions.find((q) => q.type === "photo");
      setSamples((list) =>
        list.map((s) => {
          const photo = photoQ ? s.answers[photoQ.id] : "";
          const made = RUN_RESULT[photo] ?? INITIAL_SAMPLES[0].proofs[0].image;
          return {
            ...s,
            proofs: slots.map((m) => s.proofs.find((p) => p.model === m) ?? { model: m, image: made }),
          };
        }),
      );
      setBusy(false);
      setLastRun("just now");
    }, 2000);
  };
  const perOrder = slots.reduce((sum, id) => sum + (ALL_MODELS.find((m) => m.id === id)?.cost ?? 0), 0);

  return {
    questions, setQuestions, slots, setSlots, perOrder, mockup, setMockup,
    samples, selected, setSelected, draft, setDraft, saveDraft, removeSample,
    busy, run, lastRun, maxTries, setMaxTries, maxCost, setMaxCost,
  };
}

export type Setup = ReturnType<typeof useSetupState>;
const Ctx = createContext<Setup | null>(null);

/** Wrap a layout in this; `adding`/`selected` let a harness open a state directly. */
export function SetupProvider({ children, adding, selected }: { children: ReactNode; adding?: boolean; selected?: string }) {
  const value = useSetupState({ adding, selected });
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useSetup = () => useContext(Ctx)!;

export const blankSample = (n: number): Sample => ({ id: `s${n}-${Date.now() % 1000}`, label: `Sample ${n}`, answers: {}, proofs: [] });

/* ---------- 3. proofs per order ---------- */

/** The proofs each order gets: one row per proof with its model, a delete on each, and
 * Add proof underneath. */
export function ProofsPerOrder() {
  const { slots, setSlots, perOrder } = useSetup();
  const set = (i: number, id: string) => setSlots(slots.map((s, j) => (j === i ? id : s)));
  const add = () => setSlots([...slots, ALL_MODELS.find((m) => !slots.includes(m.id))?.id ?? ALL_MODELS[0].id]);
  return (
    <div className="ls-proofs">
      <ul className="ls-slots">
        {slots.map((id, i) => {
          const m = ALL_MODELS.find((x) => x.id === id)!;
          return (
            <li key={i} className="ls-slot">
              <select className="input ls-slot__model" value={id} onChange={(e) => set(i, e.target.value)} aria-label={`Model for proof ${i + 1}`}>
                {ALL_MODELS.map((x) => (
                  <option key={x.id}>{x.id}</option>
                ))}
              </select>
              <span className="le-help ls-slot__why">{m.why}</span>
              <span className="co-num ls-slot__cost">${m.cost.toFixed(2)}</span>
              <button
                type="button"
                className="ls-slot__del"
                aria-label={`Remove proof ${i + 1}`}
                title={slots.length === 1 ? "Every order needs at least one proof" : "Remove this proof"}
                disabled={slots.length === 1}
                onClick={() => setSlots(slots.filter((_, j) => j !== i))}
              >
                <TrashIcon aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
      <div className="ls-proofs__foot">
        <button type="button" className="le-link" disabled={slots.length >= 4} onClick={add}>
          <PlusIcon weight="bold" aria-hidden="true" /> Add proof
        </button>
        <span className="le-help co-num">
          {slots.length} {slots.length === 1 ? "proof" : "proofs"} to pick from · about ${perOrder.toFixed(2)} per order
        </span>
      </div>
    </div>
  );
}

/* ---------- 4. proof mockup ---------- */

const templateOf = (c: MockupChoice) => MOCKUP_TEMPLATES.find((t) => t.name === c.template)!;

export function ProofMockupInline() {
  const { mockup, setMockup, samples, selected } = useSetup();
  const art = samples.find((s) => s.id === selected)?.proofs[0]?.image ?? INITIAL_SAMPLES[0].proofs[0].image;
  return <MockupPicker templates={MOCKUP_TEMPLATES} colours={LISTING_COLOURS} artwork={art} value={mockup} onChange={setMockup} scope="Every order on this listing starts from this. You can still adjust it on one order." />;
}

/** One line plus a small composite, for layouts that open the picker in a dialog. */
export function ProofMockupSummary({ onChange }: { onChange: () => void }) {
  const { mockup } = useSetup();
  const t = templateOf(mockup);
  return (
    <div className="ls-mock-sum">
      <span className="ls-mock-sum__img">
        <MockupComposite template={t} colour="Ivory" artwork={INITIAL_SAMPLES[1].proofs[1].image} pose={mockup.pose} />
      </span>
      <span className="ls-mock-sum__text">
        <strong>{t.name}</strong>
        <span className="le-help">Shown in the colour each buyer ordered. Every order starts from this.</span>
        <button type="button" className="le-link" onClick={onChange}>
          Change template or position
        </button>
      </span>
    </div>
  );
}

/* ---------- 5. samples ---------- */

function photoOf(s: Sample, questions: Question[]) {
  const q = questions.find((x) => x.type === "photo");
  return q ? s.answers[q.id] : undefined;
}

/** Run samples + budget + last run, one line. */
export function RunBar() {
  const { busy, run, lastRun, maxTries, setMaxTries, maxCost, setMaxCost, samples, slots } = useSetup();
  return (
    <div className="ls-runbar">
      <button type="button" className="btn btn-primary btn-sm" disabled={busy || !samples.length} onClick={run}>
        <PlayIcon weight="fill" aria-hidden="true" />
        {busy ? "Running…" : `Run ${samples.length} samples`}
      </button>
      <label className="le-budget">
        up to
        <input className="input co-num" type="number" value={maxTries} onChange={(e) => setMaxTries(Number(e.target.value))} aria-label="Max generations" />
        tries, $<input className="input co-num" value={maxCost} onChange={(e) => setMaxCost(e.target.value)} aria-label="Max cost" />
      </label>
      <span className="le-run__meta">
        {busy ? (
          <span className="co-state co-state--busy">
            <span className="co-state__dot" aria-hidden="true" />
            Design agent working on {samples.length} × {slots.length} proofs…
          </span>
        ) : (
          <>
            Last run {lastRun} ·{" "}
            <a className="le-link" href="#t3-thread" title="Opens this run's T3 thread">
              Open agent session <ArrowSquareOutIcon aria-hidden="true" />
            </a>
          </>
        )}
      </span>
    </div>
  );
}

/** The strip of samples: small thumbnails, click to select, + Add sample at the end. */
export function SampleStrip({ size = 64 }: { size?: number }) {
  const { samples, selected, setSelected, setDraft, busy, questions } = useSetup();
  return (
    <div className="ls-strip" role="listbox" aria-label="Samples">
      {samples.map((s) => {
        const p = s.proofs[0];
        const warn = s.proofs.some((x) => x.warning);
        return (
          <button
            key={s.id}
            type="button"
            role="option"
            aria-selected={s.id === selected}
            className={s.id === selected ? "ls-thumb ls-thumb--on" : "ls-thumb"}
            style={{ width: size }}
            onClick={() => setSelected(s.id)}
            title={s.label}
          >
            <span className="ls-thumb__face" style={{ width: size, height: size }}>
              {p ? <img src={p.image} alt="" style={busy ? { opacity: 0.3 } : undefined} /> : <img className="ls-thumb__photo-only" src={photoOf(s, questions)} alt="" />}
              {!p && <span className="ls-thumb__badge">Not run</span>}
              {warn && !busy && (
                <span className="ls-thumb__warn" aria-label="A proof failed a check">
                  <WarningIcon weight="fill" />
                </span>
              )}
            </span>
            <span className="ls-thumb__label">{s.label}</span>
          </button>
        );
      })}
      <button type="button" className="ls-thumb ls-thumb--add" style={{ width: size }} onClick={() => setDraft(blankSample(samples.length + 1))}>
        <span className="ls-thumb__face" style={{ width: size, height: size }}>
          <PlusIcon weight="bold" aria-hidden="true" />
        </span>
        <span className="ls-thumb__label">Add sample</span>
      </button>
    </div>
  );
}

/** The answers a sample was given, with Edit inputs and Remove. */
function Answers({ s }: { s: Sample }) {
  const { questions, setDraft, removeSample } = useSetup();
  return (
    <dl className="ls-answers">
      {questions.map((q) => (
        <div key={q.id} className="ls-answer">
          <dt>{q.text}</dt>
          <dd>
            {q.type === "photo" ? (
              s.answers[q.id] ? <img src={s.answers[q.id]} alt="Sample photo" /> : <span className="le-help">No photo</span>
            ) : s.answers[q.id] ? (
              <strong>{s.answers[q.id]}</strong>
            ) : (
              <span className="le-help">Left blank</span>
            )}
          </dd>
        </div>
      ))}
      <div className="ls-answer__btns">
        <button type="button" className="le-link" onClick={() => setDraft(s)}>
          <PencilSimpleIcon aria-hidden="true" /> Edit inputs
        </button>
        <button type="button" className="le-link ls-danger" onClick={() => removeSample(s.id)}>
          <TrashIcon aria-hidden="true" /> Remove
        </button>
      </div>
    </dl>
  );
}

/** Every sample's proofs as lightbox slides: each design, then its mockup, sample by
 * sample, so the arrows walk through all of them. The mockup is one SVG data URL. */
export function lightboxItems(samples: Sample[], mockup: MockupChoice): LightboxItem[] {
  const t = templateOf(mockup);
  return samples.flatMap((s) =>
    s.proofs.flatMap((p, i) => [
      { id: `${s.id}-${i}-design`, label: `${s.label} · ${p.model} · design`, url: p.image },
      { id: `${s.id}-${i}-mockup`, label: `${s.label} · ${p.model} · mockup on Ivory`, url: mockupUrl(t.box, mockup.pose, p.image) },
    ]),
  );
}

function mockupUrl(box: { x: number; y: number; w: number; h: number }, pose: MockupChoice["pose"], design: string) {
  const art = INLINE[design] ?? design;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="960" viewBox="0 0 480 480">` +
    `<image href="${SHIRT_INLINE.Ivory}" width="480" height="480"/>` +
    `<g transform="${poseTransform(box, pose)}"><image href="${art}" width="${box.w}" height="${box.h}" preserveAspectRatio="xMidYMid meet"/></g></svg>`;
  return "data:image/svg+xml," + encodeURIComponent(svg);
}

/** The selected sample: its proofs (design and mockup) and the answers it was given. */
/** `row` is the slim one-line version for the pinned tray. */
export function SampleDetail({ compact = false, row = false, dock = false }: { compact?: boolean; row?: boolean; dock?: boolean }) {
  const { samples, selected, questions, mockup, busy, setDraft, removeSample } = useSetup();
  const [open, setOpen] = useState<number | null>(null);
  const [actual, setActual] = useState(false);
  const s = samples.find((x) => x.id === selected) ?? samples[0];
  if (!s) return <p className="le-help">No samples yet. Add one to see what orders will look like.</p>;
  const t = templateOf(mockup);
  if (dock) {
    const items = lightboxItems(samples, mockup);
    const at = (proof: number, kind: "design" | "mockup") => items.findIndex((x) => x.id === `${s.id}-${proof}-${kind}`);
    return (
      <div className="ls-detail ls-detail--dock">
        <div className="ls-detail__proofs">
          {s.proofs.length ? (
            s.proofs.map((p, i) => (
              <figure key={i} className="ls-proof ls-proof--dock">
                <span className="ls-proof__pair">
                  <button type="button" className="ls-proof__art ls-open" onClick={() => setOpen(at(i, "design"))} aria-label={`Open ${p.model} design`}>
                    <img src={p.image} alt="" style={busy ? { opacity: 0.3 } : undefined} />
                  </button>
                  <button type="button" className="ls-proof__mock ls-open" onClick={() => setOpen(at(i, "mockup"))} aria-label={`Open ${p.model} mockup`}>
                    <MockupComposite template={t} colour="Ivory" artwork={p.image} pose={mockup.pose} />
                  </button>
                </span>
                <figcaption>
                  {p.model}
                  {p.warning && !busy && <span className="le-warn">{p.warning}</span>}
                </figcaption>
              </figure>
            ))
          ) : (
            <p className="ls-detail__empty">Not run yet. Run samples to see its proofs.</p>
          )}
        </div>
        <Answers s={s} />
        {open !== null && open >= 0 && (
          <Lightbox items={items} index={open} actualSize={actual} onActualSizeChange={setActual} onIndexChange={setOpen} onClose={() => setOpen(null)} />
        )}
      </div>
    );
  }
  return (
    <div className={row ? "ls-detail ls-detail--row" : compact ? "ls-detail ls-detail--compact" : "ls-detail"}>
      <div className="ls-detail__proofs">
        {s.proofs.length ? (
          s.proofs.map((p, i) => (
            <figure key={i} className="ls-proof">
              <span className="ls-proof__pair">
                <span className="ls-proof__art">
                  <img src={p.image} alt={`${p.model} proof`} style={busy ? { opacity: 0.3 } : undefined} />
                </span>
                {!compact && !row && (
                  <span className="ls-proof__mock">
                    <MockupComposite template={t} colour="Ivory" artwork={p.image} pose={mockup.pose} />
                  </span>
                )}
              </span>
              <figcaption>
                {p.model}
                {p.warning && !busy && <span className="le-warn">{p.warning}</span>}
              </figcaption>
            </figure>
          ))
        ) : (
          <p className="ls-detail__empty">Not run yet. Run samples to see its proofs.</p>
        )}
      </div>
      <Answers s={s} />
    </div>
  );
}

/** Add (or edit) a sample: one field per buyer question, as the buyer would answer it. */
export function SampleForm() {
  const { draft, setDraft, saveDraft, questions } = useSetup();
  const [d, setD] = useState<Sample | null>(draft);
  if (!draft) return null;
  const cur = d && d.id === draft.id ? d : draft;
  const set = (qid: string, v: string) => setD({ ...cur, answers: { ...cur.answers, [qid]: v } });
  const missing = questions.filter((q) => q.required && !cur.answers[q.id]);
  return (
    <div className="ls-form" role="dialog" aria-label="Add sample">
      <div className="ls-form__head">
        <h3>{questions.length ? "Answer the buyer questions" : "Add sample"}</h3>
        <span className="le-help">This sample is a pretend order. It answers each question the way a buyer would.</span>
      </div>
      <div className="field le-field">
        <label htmlFor="ls-sample-name">Sample name</label>
        <input id="ls-sample-name" className="input" value={cur.label} onChange={(e) => setD({ ...cur, label: e.target.value })} />
      </div>
      {questions.map((q, i) => (
        <div key={q.id} className="field le-field ls-form__q">
          <label htmlFor={`ls-a-${q.id}`}>
            <span className="ls-form__qicon">{TYPE_ICON[q.type]}</span>
            {i + 1}. {q.text}
            {!q.required && <span className="le-help ls-form__opt">Optional</span>}
          </label>
          {q.type === "photo" ? (
            cur.answers[q.id] ? (
              <span className="ls-form__photo">
                <img src={cur.answers[q.id]} alt="" />
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => set(q.id, "")}>
                  Replace
                </button>
              </span>
            ) : (
              <button id={`ls-a-${q.id}`} type="button" className="le-drop ls-form__drop" onClick={() => set(q.id, UPLOAD_PHOTO)}>
                <UploadSimpleIcon aria-hidden="true" />
                <strong>Upload a photo</strong>
                <span>JPG or PNG, like a buyer's phone photo</span>
              </button>
            )
          ) : q.type === "text" ? (
            <input id={`ls-a-${q.id}`} className="input" maxLength={q.max} value={cur.answers[q.id] ?? ""} placeholder={q.required ? "" : "Leave blank to test no answer"} onChange={(e) => set(q.id, e.target.value)} />
          ) : (
            <select id={`ls-a-${q.id}`} className="input" value={cur.answers[q.id] ?? ""} onChange={(e) => set(q.id, e.target.value)}>
              <option value="">Choose…</option>
              {(q.options ?? []).filter(Boolean).map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          )}
        </div>
      ))}
      <div className="le-qform__btns">
        <button type="button" className="btn btn-primary btn-sm" disabled={missing.length > 0} onClick={() => saveDraft(cur)}>
          Save sample
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDraft(null)}>
          Cancel
        </button>
        {missing.length > 0 && <span className="le-help">Answer the required {missing.length === 1 ? "question" : "questions"} first</span>}
      </div>
    </div>
  );
}

/** Questions editor wired to the shared list, so samples ask the same questions. */
export function SharedQuestions() {
  const { questions, setQuestions } = useSetup();
  return <QuestionsList list={questions} onList={setQuestions} />;
}
