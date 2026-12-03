// The order page's parts: page state, header, stepper, design stage, buyer, the timeline
// panel with the Next card pinned under it, and the two tools that open as dialogs (design
// editor, mockup). Sending on Etsy and approving in Printify are the Next card's own buttons.
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { BellIcon } from "@phosphor-icons/react/dist/csr/Bell";
import { CameraIcon } from "@phosphor-icons/react/dist/csr/Camera";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { CropIcon } from "@phosphor-icons/react/dist/csr/Crop";
import { HourglassIcon } from "@phosphor-icons/react/dist/csr/Hourglass";
import { MagicWandIcon } from "@phosphor-icons/react/dist/csr/MagicWand";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { RobotIcon } from "@phosphor-icons/react/dist/csr/Robot";
import { ShoppingBagIcon } from "@phosphor-icons/react/dist/csr/ShoppingBag";
import { TShirtIcon } from "@phosphor-icons/react/dist/csr/TShirt";
import { TruckIcon } from "@phosphor-icons/react/dist/csr/Truck";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { MockupComposite, MockupPicker, type MockupChoice } from "./_snapshot/_MockupPicker";
import { LISTING_MOCKUP, MOCKUP_TEMPLATES, STATE_LABEL, colourOf } from "./_fixtures";
import {
  CLASS_LABEL,
  STAGES,
  STAGE_OF,
  detailOf,
  details,
  promptFor,
  styleRef,
  type Classification,
  type Detail,
  type Event,
  type Primary,
  type ToolId,
  type Version,
} from "./_order";
import { StateTag, clearRememberedOrder, go, readRememberedOrder } from "./_parts";
import "./_order.css";

/* ---------- page state ---------- */

/** One order page's live state: which order (prototype strip, or the row clicked on Custom
 * orders), its versions and current version, its mockup, and a fake generator. */
export function useOrderPage(defaultReceipt = "4271093384") {
  const [receipt, setReceipt] = useState(() => readRememberedOrder() ?? defaultReceipt);
  useEffect(() => clearRememberedOrder(), []);
  const d = detailOf(receipt);
  const [versionsBy, setVersionsBy] = useState<Record<string, Version[]>>({});
  const [currentBy, setCurrentBy] = useState<Record<string, string | null>>({});
  const [mockupBy, setMockupBy] = useState<Record<string, MockupChoice>>({});
  const [busy, setBusy] = useState(false);
  const versions = versionsBy[receipt] ?? d.versions;
  const currentId = receipt in currentBy ? currentBy[receipt] : d.currentId;
  const current = versions.find((v) => v.id === currentId) ?? null;
  const listingMockup = LISTING_MOCKUP[d.order.style];
  const mockup = mockupBy[receipt] ?? listingMockup;
  const pick = (id: string) => setCurrentBy((m) => ({ ...m, [receipt]: id }));
  const setMockup = (c: MockupChoice) => setMockupBy((m) => ({ ...m, [receipt]: c }));

  function generate(mode: "edit" | "new", model: string) {
    setBusy(true);
    window.setTimeout(() => {
      const revisions = versions.filter((v) => v.label.startsWith("Revision")).length;
      const label = revisions > 0 ? `Revision ${revisions}` : `Candidate ${String.fromCharCode(65 + versions.length)}`;
      const base = current ?? versions[0];
      const image = mode === "edit" || !d.order.candidates[1] ? base.image : d.order.candidates[versions.length % 2].image;
      const v: Version = { id: `n${versions.length}`, label, image, model: mode === "edit" ? `${model} edit` : model, made: "Just now" };
      setVersionsBy((m) => ({ ...m, [receipt]: [...versions, v] }));
      setCurrentBy((m) => ({ ...m, [receipt]: v.id }));
      setBusy(false);
    }, 1600);
  }

  return { d, receipt, setReceipt, versions, current, pick, generate, busy, mockup, setMockup, listingMockup };
}

export type OrderPage = ReturnType<typeof useOrderPage>;

/* ---------- prototype-only order picker ---------- */

/** Not app UI: a dashed strip that swaps which order the page shows, one per status. */
export function StatePicker({ page }: { page: OrderPage }) {
  return (
    <div className="ox-proto" role="radiogroup" aria-label="Prototype: show order">
      <span className="ox-proto__label">Prototype · show</span>
      {details.map((x) => (
        <button
          key={x.order.receipt}
          type="button"
          role="radio"
          aria-checked={x.order.receipt === page.receipt}
          className={x.order.receipt === page.receipt ? "ox-proto__opt ox-proto__opt--on" : "ox-proto__opt"}
          onClick={() => page.setReceipt(x.order.receipt)}
        >
          {x.buyerFirst} · {STATE_LABEL[x.order.state]}
        </button>
      ))}
    </div>
  );
}

/* ---------- header and stepper ---------- */

export function OrderHead({ d }: { d: Detail }) {
  const o = d.order;
  return (
    <div className="ox-headrow">
      <button type="button" className="back-crumb ox-back" data-goto={go("orders")}>
        <ArrowLeftIcon aria-hidden="true" />
        Custom orders
      </button>
      <div className="page-head ox-head">
        <h1 className="page-head__title co-num">#{o.receipt}</h1>
        <StateTag state={o.state} />
        <span className="page-head__meta">
          {o.buyer} · {o.listing} · {o.variant} · ship by {o.shipBy}
        </span>
      </div>
    </div>
  );
}

export function Stepper({ d }: { d: Detail }) {
  const at = STAGE_OF[d.order.state];
  const warn = d.order.state === "needs_photo";
  const done = d.order.state === "shipped";
  return (
    <ol className="ox-steps ox-steps--compact" aria-label="Order progress">
      {STAGES.map((s, i) => {
        const state = i < at || (done && i === at) ? "done" : i === at ? (warn ? "warn" : "now") : "todo";
        return (
          <li key={s} className={`ox-step ox-step--${state}`} aria-current={i === at ? "step" : undefined}>
            <span className="ox-step__dot" aria-hidden="true">
              {state === "done" ? <CheckIcon weight="bold" size={10} /> : state === "warn" ? "!" : i + 1}
            </span>
            <span className="ox-step__name">{s}</span>
          </li>
        );
      })}
    </ol>
  );
}

/* ---------- next step ---------- */

const PRIMARY_ICON: Record<Primary["icon"], ReactNode> = {
  send: <PaperPlaneTiltIcon aria-hidden="true" />,
  printify: <ArrowSquareOutIcon aria-hidden="true" />,
  photo: <CameraIcon aria-hidden="true" />,
  reminder: <BellIcon aria-hidden="true" />,
  track: <TruckIcon aria-hidden="true" />,
  wait: <HourglassIcon aria-hidden="true" />,
};

/** Where an Etsy hand-off lands in play mode: only Hannah's proof has an extension screen. */
const ETSY_FRAME: Record<string, string> = { "4271093384": "etsy-extension/proof-ready" };

const DONE_NOTE: Record<Primary["action"], string> = {
  etsy: "Opened the conversation in Chrome. The extension has filled it in; press Send on Etsy and the status moves on.",
  printify: "Opened the order in Printify in a new tab. The status moves to In production when Printify reports it approved.",
  track: "Opened UPS tracking in a new tab.",
  wait: "",
};

/** The one thing to do now, at the top of the right column so it is always in view. The
 * main button acts directly; the others open a tool. */
export function NextStep({ d, onTool }: { d: Detail; onTool: (t: ToolId) => void }) {
  const { title, body, primary, secondary = [] } = d.next;
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => setDone(null), [d.order.receipt]);
  const waiting = primary?.action === "wait";
  return (
    <section className="ox-next" aria-label="Next step">
      <div className="ox-next__text">
        <span className="ox-next__eyebrow">Next</span>
        <h2 className="ox-next__title">{title}</h2>
        <p className="ox-next__body">{body}</p>
      </div>
      <div className="ox-next__actions">
        {primary && (
          <button
            type="button"
            className={waiting ? "btn btn-secondary" : "btn btn-primary"}
            disabled={waiting}
            data-goto={primary.action === "etsy" ? ETSY_FRAME[d.order.receipt] : undefined}
            onClick={() => setDone(primary.action)}
          >
            {PRIMARY_ICON[primary.icon]}
            {primary.label}
          </button>
        )}
        {secondary.map((s) => (
          <button key={s.label} type="button" className="btn btn-ghost" onClick={() => onTool(s.tool)}>
            {s.label}
          </button>
        ))}
      </div>
      {done && DONE_NOTE[done as Primary["action"]] && (
        <p className="ox-done">
          <CheckIcon weight="bold" aria-hidden="true" /> {DONE_NOTE[done as Primary["action"]]}
        </p>
      )}
    </section>
  );
}

/* ---------- design stage and buyer ---------- */

const templateOf = (c: MockupChoice) => MOCKUP_TEMPLATES.find((t) => t.name === c.template)!;

export function OrderMockup({ page, image }: { page: OrderPage; image: string }) {
  return <MockupComposite template={templateOf(page.mockup)} colour={colourOf(page.d.order)} artwork={image} pose={page.mockup.pose} />;
}

function roleTag(v: Version) {
  if (v.role === "sent") return <span className="tag">Buyer saw this</span>;
  if (v.role === "final") return <span className="tag tag-accent-2">Approved</span>;
  return null;
}

/** The current design beside its mockup, and every version as a strip under it. With no
 * design yet it shows the buyer's photo and what's wrong with it. */
export function DesignStage({ page, onTool, compact = false }: { page: OrderPage; onTool?: (t: ToolId) => void; compact?: boolean }) {
  const { d, versions, current, pick, busy, mockup, listingMockup } = page;
  if (!current) return <PhotoProblem d={d} onTool={onTool} />;
  const canPick = ["review", "changes"].includes(d.order.state);
  const customised = mockup !== listingMockup;
  const locked = toolReason(d, "design") !== null;
  return (
    <section className={compact ? "ox-stage ox-stage--compact" : "ox-stage"} aria-label="Design">
      <div className="ox-stage__pair">
        <figure className="ox-stage__fig">
          <div className="ox-stage__art">
            {onTool && !locked && <EditButton label="Edit design" onClick={() => onTool("design")} />}
            <img src={current.image} alt={`${current.label}: ${d.order.pet}`} style={busy ? { opacity: 0.3 } : undefined} />
            {busy && (
              <span className="co-state co-state--busy ox-stage__busy">
                <span className="co-state__dot" aria-hidden="true" />
                Generating…
              </span>
            )}
          </div>
          <figcaption>
            <strong>{current.label}</strong> · {current.model} {roleTag(current)}
          </figcaption>
        </figure>
        <figure className="ox-stage__fig">
          <div className="ox-stage__mock">
            {onTool && !locked && <EditButton label="Edit mockup" onClick={() => onTool("mockup")} />}
            <OrderMockup page={page} image={current.image} />
          </div>
          <figcaption>
            {d.order.variant} · {customised ? "adjusted for this order" : "listing's mockup"}
          </figcaption>
        </figure>
      </div>
      {current.warning && (
        <p className="ox-warn">
          <WarningIcon weight="fill" aria-hidden="true" />
          {current.warning}
        </p>
      )}
      {versions.length > 1 && (
        <div className="ox-versions" role="radiogroup" aria-label="Versions">
          {versions.map((v) => (
            <button
              key={v.id}
              type="button"
              role="radio"
              aria-checked={v.id === current.id}
              disabled={!canPick && v.id !== current.id}
              className={v.id === current.id ? "ox-version ox-version--on" : "ox-version"}
              onClick={() => pick(v.id)}
            >
              <img src={v.image} alt="" />
              <span className="ox-version__label">{v.label}</span>
              <span className="ox-version__sub">{v.role === "sent" ? "Buyer saw this" : v.model}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

/** The pencil in an image's upper-left corner that opens its tool. */
function EditButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="ox-edit" aria-label={label} title={label} onClick={onClick}>
      <PencilSimpleIcon weight="bold" aria-hidden="true" />
      Edit
    </button>
  );
}

function PhotoProblem({ d, onTool }: { d: Detail; onTool?: (t: ToolId) => void }) {
  return (
    <section className="ox-stage ox-stage--photo" aria-label="Buyer's photo">
      <figure className="ox-stage__fig">
        <div className="ox-photo-flag">
          <img src={d.order.photo} alt={`Buyer's photo: ${d.order.pet}`} />
          <span className="ox-photo-flag__box" style={{ left: "44%", top: "22%", width: "40%", height: "60%" }} />
        </div>
        <figcaption>
          <WarningIcon weight="fill" className="ox-ico-warn" aria-hidden="true" /> Too dark: the right half of Maple's face is in shadow. Nothing was generated.
          {onTool && (
            <button type="button" className="ox-link" onClick={() => onTool("design")}>
              <MagicWandIcon aria-hidden="true" /> Generate anyway
            </button>
          )}
        </figcaption>
      </figure>
    </section>
  );
}

export function BuyerPanel({ d }: { d: Detail }) {
  const o = d.order;
  return (
    <section className="ox-buyer ox-buyer--row" aria-label="From the buyer">
      <img className="ox-buyer__photo" src={o.photo} alt={`Buyer's photo: ${o.pet}`} />
      <dl className="ox-facts">
        <dt>Buyer</dt>
        <dd>
          {o.buyer} <span className="co-muted">· placed {/^[A-Z][a-z]+day$/.test(o.placed) ? o.placed.toLowerCase() : o.placed}</span>
        </dd>
        <dt>Name on shirt</dt>
        <dd>{o.text ? <strong>{o.text}</strong> : <span className="co-muted">None given</span>}</dd>
        <dt>Shirt</dt>
        <dd>{o.variant}</dd>
        <dt>Listing</dt>
        <dd>
          <button type="button" className="ox-link ox-link--flush" data-goto={go("custom-listing")}>
            {o.listing}
          </button>
        </dd>
      </dl>
    </section>
  );
}

/* ---------- tools ---------- */

export const TOOLS: { id: ToolId; label: string; icon: ReactNode; hint: string }[] = [
  { id: "design", label: "Design editor", icon: <MagicWandIcon aria-hidden="true" />, hint: "Refine the prompt, edit or generate" },
  { id: "mockup", label: "Mockup", icon: <TShirtIcon aria-hidden="true" />, hint: "Template and position for this order" },
];
export const toolLabel = (t: ToolId) => TOOLS.find((x) => x.id === t)!.label;

/** Why a tool can't change anything in this status, or null when it can. */
export function toolReason(d: Detail, t: ToolId): string | null {
  if (["printify", "in_production", "shipped"].includes(d.order.state)) return "Locked: the buyer approved this design";
  if (t === "mockup" && !d.versions.length) return "No design yet";
  return null;
}

/** The tool dialog: takes over most of the screen, the order page dimmed behind it. */
export function ToolDialog({ tool, page, onClose }: { tool: ToolId; page: OrderPage; onClose: () => void }) {
  const { d } = page;
  return (
    <div className="oxd-modal-root">
      <div className="modal-backdrop" onClick={onClose} />
      <div className="oxd-modal" role="dialog" aria-label={toolLabel(tool)}>
        <div className="oxd-modal__head">
          <h2>{toolLabel(tool)}</h2>
          <span className="co-muted co-small">
            #{d.order.receipt} · {d.order.buyer} · {d.order.variant}
          </span>
          <button type="button" className="oxd-close" aria-label="Close" onClick={onClose}>
            <XIcon aria-hidden="true" />
          </button>
        </div>
        <div className="oxd-modal__body">{tool === "design" ? <DesignTool page={page} /> : <MockupTool page={page} />}</div>
        <div className="oxd-modal__foot">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

const MODELS = [
  { id: "Nano Banana 2.1", cost: "$0.03", hint: "Closer to the style reference" },
  { id: "GPT Image 2", cost: "$0.05", hint: "Closer likeness" },
];

/** Design editor: what the buyer said, the inputs, edit vs generate new, the prompt as a
 * per-order copy, models; the result and every version on the right. */
export function DesignTool({ page }: { page: OrderPage }) {
  const { d, current, generate, busy } = page;
  const original = promptFor(d);
  const [prompt, setPrompt] = useState(original);
  const ask = [...d.events].reverse().find((e) => e.kind === "buyer" && e.classified === "changes");
  const [notes, setNotes] = useState(ask && "text" in ask ? ask.text : "");
  const [mode, setMode] = useState<"edit" | "new">(current ? "edit" : "new");
  const [models, setModels] = useState<string[]>(mode === "edit" ? ["Nano Banana 2.1"] : MODELS.map((m) => m.id));
  const proofsSent = d.versions.filter((v) => v.role === "sent").length;
  const used = Math.max(0, proofsSent - 1);
  const locked = toolReason(d, "design");
  const said = d.events.filter((e) => e.kind === "buyer" && !e.preOrder);
  return (
    <div className="oxd-design">
      <div className="ox-tool">
        {locked && <p className="ox-tool__locked">{locked}. Regenerating would need a new approval.</p>}
        <div className="ox-refs">
          <figure>
            <img src={d.order.photo} alt="" />
            <figcaption>
              Buyer photo{" "}
              <button type="button" className="ox-link">
                <CropIcon aria-hidden="true" /> Re-crop
              </button>
            </figcaption>
          </figure>
          <figure>
            <img src={styleRef(d.order)} alt="" className="ox-refs__ref" />
            <figcaption>Style reference · from the listing</figcaption>
          </figure>
          <div className="oxd-said">
            <span className="ox-tool__eyebrow">What {d.buyerFirst} said</span>
            {said.length ? (
              said.map((e, i) => (
                <p key={i} className="ox-tl__msg ox-tl__msg--buyer">
                  {"text" in e ? e.text : ""}
                </p>
              ))
            ) : (
              <p className="co-muted co-small">Nothing yet.</p>
            )}
            <span className="co-small co-muted">Name on shirt: {d.order.text ?? "none"}</span>
          </div>
        </div>

        <div className="seg ox-seg" role="radiogroup" aria-label="Start from">
          <button type="button" role="radio" aria-checked={mode === "edit"} disabled={!current} className={mode === "edit" ? "seg-opt seg-opt--on" : "seg-opt"} onClick={() => setMode("edit")}>
            Edit {current ? current.label : "current"}
          </button>
          <button type="button" role="radio" aria-checked={mode === "new"} className={mode === "new" ? "seg-opt seg-opt--on" : "seg-opt"} onClick={() => setMode("new")}>
            Generate new
          </button>
        </div>

        {mode === "edit" ? (
          <div className="field">
            <label htmlFor="ox-notes">What should change?</label>
            <textarea id="ox-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. make the bandana blue, lighten the ears" />
            <span className="ox-help">Edits keep everything else. Spelling fixes always generate new, so the lettering comes out clean.</span>
          </div>
        ) : (
          <div className="field">
            <label htmlFor="ox-prompt">
              Prompt {prompt !== original && <span className="tag tag-accent">Changed for this order</span>}
            </label>
            <textarea id="ox-prompt" rows={6} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
            <span className="ox-help">
              From the listing's prompt v3, filled in with this order's answers. Changes here stay on this order.{" "}
              {prompt !== original && (
                <button type="button" className="ox-link ox-link--flush" onClick={() => setPrompt(original)}>
                  Reset
                </button>
              )}
            </span>
          </div>
        )}

        <fieldset className="ox-models">
          <legend>Models</legend>
          {MODELS.map((m) => (
            <label key={m.id} className="ox-model">
              <input type="checkbox" checked={models.includes(m.id)} onChange={() => setModels(models.includes(m.id) ? models.filter((x) => x !== m.id) : [...models, m.id])} />
              <span>
                {m.id} <span className="co-muted">· {m.cost} · {m.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>

        <div className="ox-tool__foot">
          <button type="button" className="btn btn-primary" disabled={busy || !!locked || !models.length} onClick={() => generate(mode, models[0])}>
            {busy ? <ArrowsClockwiseIcon aria-hidden="true" /> : <MagicWandIcon aria-hidden="true" />}
            {busy ? "Generating…" : mode === "edit" ? "Edit design" : `Generate ${models.length > 1 ? `${models.length} candidates` : "1 candidate"}`}
          </button>
          <span className="co-muted co-small">{proofsSent > 0 ? `Sending the result uses revision ${used + 1} of 2 free.` : "Free until the first proof is sent."}</span>
        </div>
      </div>
      <div className="oxd-result">
        <span className="ox-tool__eyebrow">Result</span>
        {current ? <DesignStage page={page} compact /> : <p className="co-muted co-small">Generated designs appear here.</p>}
      </div>
    </div>
  );
}

/** Mockup: the shared picker in order mode. Starts from the listing's default; changes stay
 * on this order. */
export function MockupTool({ page }: { page: OrderPage }) {
  const { d, current, mockup, setMockup, listingMockup } = page;
  if (!current) return <p className="ox-tool__locked">No design yet. The mockup opens once there is a design.</p>;
  return (
    <MockupPicker
      templates={MOCKUP_TEMPLATES}
      colours={[colourOf(d.order)]}
      artwork={current.image}
      value={mockup}
      onChange={setMockup}
      listingDefault={listingMockup}
    />
  );
}

/* ---------- timeline ---------- */

const CLASS_TONE: Record<Classification, string> = { changes: "accent", approval: "ok", question: "warn", note: "neutral" };

/** The right-hand column: the Next card on top, then messages and app steps in their own
 * scroll area, opened at the newest (older ones scroll up). */
export function TimelinePanel({ page, onTool }: { page: OrderPage; onTool: (t: ToolId) => void }) {
  const { d } = page;
  const [filter, setFilter] = useState<"all" | "messages" | "app">("all");
  const scroller = useRef<HTMLDivElement>(null);
  const [older, setOlder] = useState(false);
  const shown = d.events.filter((e) => filter === "all" || (filter === "messages" ? e.kind === "buyer" || e.kind === "seller" : e.kind !== "buyer" && e.kind !== "seller"));
  const days = [...new Set(shown.map((e) => e.day))];
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    setOlder(el.scrollTop > 4);
  }, [d.order.receipt, filter]);
  return (
    <aside className="oxd-tl" aria-label="Next step and timeline">
      <NextStep d={d} onTool={onTool} />
      <div className="oxd-tl__bar">
        <h2 className="oxd-tl__title">Timeline</h2>
        <div className="seg ox-seg oxd-tl__seg" role="radiogroup" aria-label="Show">
          {(["all", "messages", "app"] as const).map((f) => (
            <button key={f} type="button" role="radio" aria-checked={filter === f} className={filter === f ? "seg-opt seg-opt--on" : "seg-opt"} onClick={() => setFilter(f)}>
              {f === "all" ? "All" : f === "messages" ? "Messages" : "App"}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="ox-link"
          title="Open the conversation on Etsy"
          data-goto={d.order.receipt === "4270811257" ? "etsy-extension/reply-captured" : ETSY_FRAME[d.order.receipt]}
        >
          <ArrowSquareOutIcon aria-hidden="true" /> Etsy
        </button>
      </div>
      <div className="oxd-tl__scroll" ref={scroller} onScroll={(e) => setOlder(e.currentTarget.scrollTop > 4)}>
        {older && <span className="oxd-tl__older">Scroll up for older</span>}
        <Timeline d={d} days={days} events={shown} />
      </div>
    </aside>
  );
}

export function Timeline({ d, days, events }: { d: Detail; days: string[]; events: Event[] }) {
  return (
    <ol className="ox-tl">
      {days.map((day) => (
        <li key={day} className="ox-tl__day">
          <span className="ox-tl__date">{day}</span>
          <ol>
            {events
              .filter((e) => e.day === day)
              .map((e, i) => (
                <TimelineItem key={`${d.order.receipt}-${day}-${i}`} d={d} e={e} />
              ))}
          </ol>
        </li>
      ))}
    </ol>
  );
}

function TimelineItem({ d, e }: { d: Detail; e: Event }) {
  const [cls, setCls] = useState<Classification | undefined>(e.kind === "buyer" ? e.classified : undefined);
  const [menu, setMenu] = useState(false);
  const icon =
    e.kind === "buyer" ? <span className="ox-tl__avatar">{d.order.buyer[0]}</span> :
    e.kind === "seller" ? <span className="ox-tl__avatar ox-tl__avatar--me">N</span> :
    e.kind === "order" ? <ShoppingBagIcon aria-hidden="true" /> :
    e.kind === "warn" ? <WarningIcon weight="fill" aria-hidden="true" /> :
    <RobotIcon aria-hidden="true" />;
  const sentImage = d.versions.find((v) => v.role === "sent" || v.role === "final")?.image ?? d.versions[0]?.image;
  return (
    <li className={`ox-tl__item ox-tl__item--${e.kind}`}>
      <span className="ox-tl__icon">{icon}</span>
      <div className="ox-tl__body">
        <div className="ox-tl__head">
          <span className="ox-tl__who">{e.kind === "buyer" ? d.order.buyer : e.kind === "seller" ? "You" : e.kind === "order" ? "Etsy" : "App"}</span>
          <span className="co-muted co-num">{e.time}</span>
          {e.kind === "buyer" && e.preOrder && <span className="tag">Before the order</span>}
        </div>
        {"text" in e ? <p className={e.kind === "buyer" ? "ox-tl__msg ox-tl__msg--buyer" : "ox-tl__msg"}>{e.text}</p> : <p className="ox-tl__title">{e.title}</p>}
        {"detail" in e && e.detail && <p className="ox-tl__detail">{e.detail}</p>}
        {"images" in e && e.images && (
          <div className="ox-tl__imgs">
            {e.images.map((img, i) =>
              img === "design" ? <img key={i} src={sentImage} alt="Proof design" /> :
              img === "mockup" ? (
                <span key={i} className="ox-tl__mock">
                  <MockupComposite template={templateOf(LISTING_MOCKUP[d.order.style])} colour={colourOf(d.order)} artwork={sentImage!} pose={LISTING_MOCKUP[d.order.style].pose} />
                </span>
              ) : (
                <img key={i} src={img} alt="" />
              ),
            )}
          </div>
        )}
        {e.kind === "buyer" && cls && (
          <div className="ox-tl__class">
            <span className={`ox-chip ox-chip--${CLASS_TONE[cls]}`}>{CLASS_LABEL[cls]}</span>
            {e.action && cls === e.classified && <span className="ox-tl__action">→ {e.action}</span>}
            {cls !== e.classified && <span className="ox-tl__action">→ Re-run as {CLASS_LABEL[cls].toLowerCase()}: the order updates when you confirm.</span>}
            <span className="row-menu ox-tl__fix">
              <button type="button" className="ox-link" aria-expanded={menu} onClick={() => setMenu(!menu)}>
                Not right?
              </button>
              {menu && (
                <span className="row-menu__panel ox-tl__menu">
                  {(Object.keys(CLASS_LABEL) as Classification[])
                    .filter((c) => c !== cls)
                    .map((c) => (
                      <button key={c} type="button" className="row-menu__item" onClick={() => { setCls(c); setMenu(false); }}>
                        Mark as {CLASS_LABEL[c].toLowerCase()}
                      </button>
                    ))}
                </span>
              )}
            </span>
          </div>
        )}
      </div>
    </li>
  );
}
