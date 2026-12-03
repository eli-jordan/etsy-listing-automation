// The order page's parts: page state, header, stepper, design stage, buyer, the timeline
// panel with the Next card pinned under it, and the two tools that open as dialogs (design
// editor, mockup). Sending on Etsy and approving in Printify are the Next card's own buttons.
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { BellIcon } from "@phosphor-icons/react/dist/csr/Bell";
import { CameraIcon } from "@phosphor-icons/react/dist/csr/Camera";
import { ChatsCircleIcon } from "@phosphor-icons/react/dist/csr/ChatsCircle";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { CropIcon } from "@phosphor-icons/react/dist/csr/Crop";
import { DesktopIcon } from "@phosphor-icons/react/dist/csr/Desktop";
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
import { MockupComposite, MockupPicker, type MockupChoice } from "../../components/_MockupPicker";
import { LISTING_MOCKUP, MOCKUP_TEMPLATES, STATE_LABEL, colourOf } from "./_fixtures";
import {
  CLASS_LABEL,
  STAGES,
  STAGE_OF,
  detailOf,
  details,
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
  const [extraBy, setExtraBy] = useState<Record<string, Event[]>>({});
  /** While a design agent run is going: what it is doing right now. */
  const [run, setRun] = useState<string | null>(null);
  const busy = run !== null;
  const versions = versionsBy[receipt] ?? d.versions;
  const currentId = receipt in currentBy ? currentBy[receipt] : d.currentId;
  const current = versions.find((v) => v.id === currentId) ?? null;
  const listingMockup = LISTING_MOCKUP[d.order.style];
  const mockup = mockupBy[receipt] ?? listingMockup;
  const events = [...d.events, ...(extraBy[receipt] ?? [])];
  const pick = (id: string) => setCurrentBy((m) => ({ ...m, [receipt]: id }));
  const setMockup = (c: MockupChoice) => setMockupBy((m) => ({ ...m, [receipt]: c }));

  /** A fake design agent run: steps through what the agent does, then saves one version
   * and logs the run to the timeline with a link to its T3 thread. */
  function runAgent(job: "edit" | "new", models: string[]) {
    const model = models[0];
    const steps = [
      job === "edit" ? `Editing ${current?.label ?? "the design"} with ${model}…` : `Generating with ${model}…`,
      "Checking likeness, stray text and the reference strip…",
      "Saving the version…",
    ];
    steps.forEach((step, i) => window.setTimeout(() => setRun(step), i * 900));
    window.setTimeout(() => {
      const revisions = versions.filter((v) => v.label.startsWith("Revision")).length;
      const label = revisions > 0 ? `Revision ${revisions}` : `Candidate ${String.fromCharCode(65 + versions.length)}`;
      const base = current ?? versions[0];
      const image = base && (job === "edit" || !d.order.candidates[1]) ? base.image : d.order.candidates[versions.length % 2]?.image ?? d.fallbackImage!;
      const v: Version = { id: `n${versions.length}`, label, image, model: job === "edit" ? `${model} edit` : model, made: "Just now" };
      const runNo = events.filter((e) => e.kind === "app" && e.agentRun).length + 1;
      const logged: Event = {
        kind: "app",
        day: "Wed, Dec 2",
        time: "Just now",
        title: `Design agent run · 1 version${job === "edit" ? " · edited with your notes" : ""}`,
        detail: `${v.model} · 1 generation · ${model.startsWith("GPT") ? "$0.05" : "$0.03"}`,
        images: [image],
        agentRun: `Design run · #${receipt} · ${runNo}`,
      };
      setVersionsBy((m) => ({ ...m, [receipt]: [...versions, v] }));
      setCurrentBy((m) => ({ ...m, [receipt]: v.id }));
      setExtraBy((m) => ({ ...m, [receipt]: [...(m[receipt] ?? []), logged] }));
      setRun(null);
    }, steps.length * 900);
  }

  return { d, receipt, setReceipt, versions, current, pick, runAgent, run, busy, events, mockup, setMockup, listingMockup };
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
      <button type="button" className="back-crumb ox-back" data-route={go("orders")}>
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
  const warn = d.order.state === "needs_photo" || d.order.state === "blocked";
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
  retry: <ArrowsClockwiseIcon aria-hidden="true" />,
};

/** Where an Etsy hand-off lands in play mode: only Hannah's proof has an extension screen. */
const ETSY_FRAME: Record<string, string> = { "4271093384": "etsy-extension/proof-ready" };

const DONE_NOTE: Record<Primary["action"], string> = {
  etsy: "Opened the conversation in Chrome. The extension has filled it in; press Send on Etsy and the status moves on.",
  printify: "Opened the order in Printify in a new tab. The status moves to In production when Printify reports it approved.",
  track: "Opened UPS tracking in a new tab.",
  wait: "",
  retry: "T3 Code still isn't running. Open it, then retry, or wait for the next hourly sync.",
};

/** The one thing to do now, at the top of the right column so it is always in view. The
 * main button acts directly; the others open a tool. */
export function NextStep({ d, onTool, phone = false }: { d: Detail; onTool: (t: ToolId) => void; phone?: boolean }) {
  const { title, body, primary, secondary = [] } = d.next;
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => setDone(null), [d.order.receipt]);
  const waiting = primary?.action === "wait";
  /** On a phone there is no Chrome extension: the Etsy hand-off waits for the computer. */
  const fromComputer = phone && primary?.action === "etsy";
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
            data-route={primary.action === "etsy" && !phone ? ETSY_FRAME[d.order.receipt] : undefined}
            onClick={() => setDone(fromComputer ? "computer" : primary.action)}
          >
            {fromComputer ? <DesktopIcon aria-hidden="true" /> : PRIMARY_ICON[primary.icon]}
            {fromComputer ? "Send from your computer" : primary.label}
          </button>
        )}
        {secondary.map((s) => (
          <button key={s.label} type="button" className="btn btn-ghost" onClick={() => onTool(s.tool)}>
            {s.label}
          </button>
        ))}
      </div>
      {fromComputer && done !== "computer" && <p className="ox-next__phone-note">Sending goes through the Etsy extension in Chrome, so it happens on your computer.</p>}
      {done === "computer" && (
        <p className="ox-done">
          <CheckIcon weight="bold" aria-hidden="true" /> Ready on your computer: open this order there and press {primary?.label}. The extension fills in the Etsy message.
        </p>
      )}
      {done && done !== "computer" && DONE_NOTE[done as Primary["action"]] && (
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
  if (!current) return <PhotoProblem d={d} onTool={onTool} busy={busy} />;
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
                Design agent working…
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
              <span className="ox-version__label">
                {v.label}
                {v.warning && <WarningIcon weight="fill" className="ox-ico-warn" aria-label="Failed a check" />}
              </span>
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

/** No design yet: the buyer's photo, and why nothing was generated. */
function PhotoProblem({ d, onTool, busy }: { d: Detail; onTool?: (t: ToolId) => void; busy?: boolean }) {
  const dark = d.order.state === "needs_photo";
  return (
    <section className="ox-stage ox-stage--photo" aria-label="Buyer's photo">
      <figure className="ox-stage__fig">
        <div className="ox-photo-flag">
          <img src={d.order.photo} alt={`Buyer's photo: ${d.order.pet}`} />
          {dark && <span className="ox-photo-flag__box" style={{ left: "44%", top: "22%", width: "40%", height: "60%" }} />}
          {busy && (
            <span className="co-state co-state--busy ox-stage__busy">
              <span className="co-state__dot" aria-hidden="true" />
              Design agent working…
            </span>
          )}
        </div>
        <figcaption>
          <WarningIcon weight="fill" className="ox-ico-warn" aria-hidden="true" />{" "}
          {dark ? "Too dark: the right half of Maple's face is in shadow. Nothing was generated." : "Nothing generated yet: the design agent couldn't start because T3 Code isn't running."}
          {onTool && dark && (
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
          <button type="button" className="ox-link ox-link--flush" data-route={go("custom-listing")}>
            {o.listing}
          </button>
        </dd>
      </dl>
    </section>
  );
}

/* ---------- tools ---------- */

export const TOOLS: { id: ToolId; label: string; icon: ReactNode; hint: string }[] = [
  { id: "design", label: "Design editor", icon: <MagicWandIcon aria-hidden="true" />, hint: "Run the design agent, or work on it in T3" },
  { id: "mockup", label: "Mockup", icon: <TShirtIcon aria-hidden="true" />, hint: "Template and position for this order" },
];
export const toolLabel = (t: ToolId) => TOOLS.find((x) => x.id === t)!.label;

/** Why a tool can't change anything in this status, or null when it can. */
export function toolReason(d: Detail, t: ToolId): string | null {
  if (d.order.state === "blocked") return "T3 Code isn't running, so the design agent can't start";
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

/** The listing's models: the only ones the agent may use. */
const MODELS = [
  { id: "Nano Banana 2.1", cost: 0.03, hint: "Closer to the style reference" },
  { id: "GPT Image 2", cost: 0.05, hint: "Closer likeness" },
];

/** Design editor: tell the design agent what to do. The job, the seller's notes, the
 * listing's models and a small budget go to a headless run; the same skill can also be
 * opened in T3 to work on it interactively. Either way new versions land in the strip. */
export function DesignTool({ page }: { page: OrderPage }) {
  const { d, current, runAgent, run, busy } = page;
  const ask = [...d.events].reverse().find((e) => e.kind === "buyer" && e.classified === "changes");
  const [notes, setNotes] = useState(ask && "text" in ask ? ask.text : "");
  const [job, setJob] = useState<"edit" | "new">(current ? "edit" : "new");
  const [models, setModels] = useState<string[]>(job === "edit" ? ["Nano Banana 2.1"] : MODELS.map((m) => m.id));
  const [maxRuns, setMaxRuns] = useState(job === "edit" ? 2 : 4);
  const [opened, setOpened] = useState(false);
  const proofsSent = d.versions.filter((v) => v.role === "sent").length;
  const used = Math.max(0, proofsSent - 1);
  const locked = toolReason(d, "design");
  const approved = ["printify", "in_production", "shipped"].includes(d.order.state);
  const said = d.events.filter((e) => e.kind === "buyer" && !e.preOrder);
  const perRun = Math.max(...models.map((m) => MODELS.find((x) => x.id === m)!.cost), 0);
  const cap = (perRun * maxRuns).toFixed(2);
  return (
    <div className="oxd-design">
      <div className="ox-tool">
        {locked && <p className="ox-tool__locked">{locked}.{approved ? " A new design would need a new approval." : " Start T3 Code, then run the agent again."}</p>}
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
            <figcaption>
              Style ·{" "}
              <button type="button" className="ox-link ox-link--flush" data-route={go("custom-listing")}>
                set on the listing
              </button>
            </figcaption>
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

        <div className="seg ox-seg" role="radiogroup" aria-label="Job">
          <button type="button" role="radio" aria-checked={job === "edit"} disabled={!current} className={job === "edit" ? "seg-opt seg-opt--on" : "seg-opt"} onClick={() => setJob("edit")}>
            Edit {current ? current.label : "current"}
          </button>
          <button type="button" role="radio" aria-checked={job === "new"} className={job === "new" ? "seg-opt seg-opt--on" : "seg-opt"} onClick={() => setJob("new")}>
            Generate new
          </button>
        </div>

        <div className="field">
          <label htmlFor="ox-notes">Notes for the agent</label>
          <textarea
            id="ox-notes"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={job === "edit" ? "What should change? e.g. make the bandana blue, lighten the ears" : "Anything to do differently this time (optional)"}
          />
          <span className="ox-help">
            {job === "edit" ? "An edit keeps everything else. Spelling fixes always generate new, so the lettering comes out clean." : "The agent follows the listing's style and the design skill; notes only steer this order."}
          </span>
        </div>

        <div className="oxd-run-opts">
          <fieldset className="ox-models">
            <legend>Models · from the listing</legend>
            {MODELS.map((m) => (
              <label key={m.id} className="ox-model">
                <input type="checkbox" checked={models.includes(m.id)} onChange={() => setModels(models.includes(m.id) ? models.filter((x) => x !== m.id) : [...models, m.id])} />
                <span>
                  {m.id} <span className="co-muted">· ${m.cost.toFixed(2)} · {m.hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <fieldset className="ox-models oxd-budget">
            <legend>Budget for this run</legend>
            <label className="ox-model">
              Up to
              <input className="input oxd-num" type="number" min={1} max={8} value={maxRuns} onChange={(e) => setMaxRuns(Number(e.target.value) || 1)} />
              generations
            </label>
            <span className="co-small co-muted co-num">At most ${cap}. A failed check is regenerated within this.</span>
          </fieldset>
        </div>

        {busy ? (
          <div className="oxd-working" role="status">
            <span className="co-state co-state--busy">
              <span className="co-state__dot" aria-hidden="true" />
              Design agent working
            </span>
            <span className="co-small">{run}</span>
          </div>
        ) : (
          <div className="ox-tool__foot">
            <button type="button" className="btn btn-primary" disabled={!!locked || !models.length} onClick={() => runAgent(job, models)}>
              <RobotIcon aria-hidden="true" />
              Run design agent
            </button>
            <button type="button" className="btn btn-ghost" disabled={!!locked} onClick={() => setOpened(true)} title="Open the same design skill in T3 Code and work on it together">
              <ChatsCircleIcon aria-hidden="true" />
              Work on this with an agent
            </button>
            <span className="co-muted co-small">{proofsSent > 0 ? `Sending the result uses revision ${used + 1} of 2 free.` : "Free until the first proof is sent."}</span>
          </div>
        )}
        {opened && (
          <p className="ox-done">
            <ArrowSquareOutIcon aria-hidden="true" /> Opened a design session for #{d.order.receipt} in T3 Code. Versions you save there appear in the strip here.
          </p>
        )}
      </div>
      <div className="oxd-result">
        <span className="ox-tool__eyebrow">Versions</span>
        {current || busy ? <DesignStage page={page} compact /> : <p className="co-muted co-small">The agent's versions appear here.</p>}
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
export function TimelinePanel({ page, onTool, phone = false }: { page: OrderPage; onTool: (t: ToolId) => void; phone?: boolean }) {
  const { d } = page;
  const [filter, setFilter] = useState<"all" | "messages" | "app">("all");
  const scroller = useRef<HTMLDivElement>(null);
  const [older, setOlder] = useState(false);
  const shown = page.events.filter((e) => filter === "all" || (filter === "messages" ? e.kind === "buyer" || e.kind === "seller" : e.kind !== "buyer" && e.kind !== "seller"));
  const days = [...new Set(shown.map((e) => e.day))];
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    setOlder(el.scrollTop > 4);
  }, [d.order.receipt, filter, page.events.length]);
  return (
    <aside className="oxd-tl" aria-label="Next step and timeline">
      <NextStep d={d} onTool={onTool} phone={phone} />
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
          data-route={d.order.receipt === "4270811257" ? "etsy-extension/reply-captured" : ETSY_FRAME[d.order.receipt]}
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
        {e.kind === "app" && e.agentRun && (
          <button type="button" className="ox-link ox-link--flush ox-tl__session" title={`${e.agentRun} · opens in T3 Code`}>
            <ArrowSquareOutIcon aria-hidden="true" /> Open agent session
          </button>
        )}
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
