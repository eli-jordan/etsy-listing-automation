// The unified order page's parts, shared by the three variations: page state, header, stepper,
// next step, design stage, buyer panel, and the five tools (design editor, mockup editor,
// conversation timeline, Send on Etsy, Printify). Variations differ only in how they arrange
// these and how a tool opens.
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { BellIcon } from "@phosphor-icons/react/dist/csr/Bell";
import { CameraIcon } from "@phosphor-icons/react/dist/csr/Camera";
import { ChatCircleTextIcon } from "@phosphor-icons/react/dist/csr/ChatCircleText";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { CropIcon } from "@phosphor-icons/react/dist/csr/Crop";
import { HourglassIcon } from "@phosphor-icons/react/dist/csr/Hourglass";
import { MagicWandIcon } from "@phosphor-icons/react/dist/csr/MagicWand";
import { PackageIcon } from "@phosphor-icons/react/dist/csr/Package";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { RobotIcon } from "@phosphor-icons/react/dist/csr/Robot";
import { ShoppingBagIcon } from "@phosphor-icons/react/dist/csr/ShoppingBag";
import { TShirtIcon } from "@phosphor-icons/react/dist/csr/TShirt";
import { TruckIcon } from "@phosphor-icons/react/dist/csr/Truck";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useEffect, useState, type ReactNode } from "react";
import { PositionStage } from "../template-positions/_PositionStage";
import { clampPose, deg, pct, signedPct, type Pose } from "../template-positions/_geometry";
import "../template-positions/_positions.css";
import { foldedBox, limits, photos } from "../template-positions/_fixtures";
import { STATE_LABEL, shirts } from "./_fixtures";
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

/** One order page's live state: which order (prototype picker or the row clicked on Custom
 * orders), its versions, the current version, and a fake generator for the design tool. */
export function useOrderPage(defaultReceipt = "4271093384") {
  const [receipt, setReceipt] = useState(() => readRememberedOrder() ?? defaultReceipt);
  useEffect(() => clearRememberedOrder(), []);
  const d = detailOf(receipt);
  const [versionsBy, setVersionsBy] = useState<Record<string, Version[]>>({});
  const [currentBy, setCurrentBy] = useState<Record<string, string | null>>({});
  const [busy, setBusy] = useState(false);
  const versions = versionsBy[receipt] ?? d.versions;
  const currentId = receipt in currentBy ? currentBy[receipt] : d.currentId;
  const current = versions.find((v) => v.id === currentId) ?? null;
  const pick = (id: string) => setCurrentBy((m) => ({ ...m, [receipt]: id }));

  function generate(mode: "edit" | "new", model: string) {
    setBusy(true);
    window.setTimeout(() => {
      const sentCount = versions.filter((v) => v.label.startsWith("Revision")).length;
      const label = sentCount > 0 ? `Revision ${sentCount}` : `Candidate ${String.fromCharCode(65 + versions.length)}`;
      const base = current ?? versions[0];
      const image = mode === "edit" || !d.order.candidates[1] ? base.image : d.order.candidates[versions.length % 2].image;
      const v: Version = { id: `n${versions.length}`, label, image, model: mode === "edit" ? `${model} edit` : model, made: "Just now" };
      setVersionsBy((m) => ({ ...m, [receipt]: [...versions, v] }));
      setCurrentBy((m) => ({ ...m, [receipt]: v.id }));
      setBusy(false);
    }, 1600);
  }

  return { d, receipt, setReceipt, versions, current, pick, generate, busy };
}

export type OrderPage = ReturnType<typeof useOrderPage>;

/* ---------- prototype-only order picker ---------- */

/** Not app UI: a dashed strip that swaps which order the page shows, so one frame can show
 * every status. Clicking a row on Custom orders lands on that order too. */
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

/* ---------- header, stepper, next step ---------- */

export function OrderHead({ d, children }: { d: Detail; children?: ReactNode }) {
  const o = d.order;
  return (
    <>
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
        <div className="page-head__actions">{children}</div>
      </div>
    </>
  );
}

export function Stepper({ d, compact = false }: { d: Detail; compact?: boolean }) {
  const at = STAGE_OF[d.order.state];
  const warn = d.order.state === "needs_photo";
  const done = d.order.state === "shipped";
  return (
    <ol className={compact ? "ox-steps ox-steps--compact" : "ox-steps"} aria-label="Order progress">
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

const PRIMARY_ICON: Record<Primary["icon"], ReactNode> = {
  send: <PaperPlaneTiltIcon aria-hidden="true" />,
  printify: <ArrowSquareOutIcon aria-hidden="true" />,
  photo: <CameraIcon aria-hidden="true" />,
  reminder: <BellIcon aria-hidden="true" />,
  track: <TruckIcon aria-hidden="true" />,
  wait: <HourglassIcon aria-hidden="true" />,
};

/** The one thing to do now. Same card, same place, every status; only the words and the
 * button change. Buttons open tools (`onTool`). */
export function NextStep({ d, onTool, inline = false }: { d: Detail; onTool: (t: ToolId) => void; inline?: boolean }) {
  const { title, body, primary, secondary = [] } = d.next;
  const waiting = primary?.icon === "wait";
  return (
    <section className={inline ? "ox-next ox-next--inline" : "ox-next"} aria-label="Next step">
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
            onClick={() => onTool(primary.tool)}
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
    </section>
  );
}

/* ---------- design stage and buyer ---------- */

export function Mockup({ d, image, pose, small = false }: { d: Detail; image: string; pose?: Pose; small?: boolean }) {
  return (
    <div className={small ? "ox-mock ox-mock--small" : "ox-mock"}>
      <PositionStage photo={d.order.shirt} size={{ w: 480, h: 480 }} artwork={image} layers={[{ id: "main", box: foldedBox, pose: pose ?? IDENTITY }]} limits={limits} />
    </div>
  );
}

const IDENTITY: Pose = { scale: 1, dx: 0, dy: 0, rotation: 0 };

function roleTag(v: Version) {
  if (v.role === "sent") return <span className="tag">Buyer saw this</span>;
  if (v.role === "final") return <span className="tag tag-accent-2">Printed</span>;
  return null;
}

/** The current design beside its mockup, and every version as a strip under it. The same
 * block in every status; with no design yet it shows the buyer's photo instead. */
export function DesignStage({ page, onTool, pose }: { page: OrderPage; onTool?: (t: ToolId) => void; pose?: Pose }) {
  const { d, versions, current, pick, busy } = page;
  if (!current) return <PhotoProblem d={d} onTool={onTool} />;
  const canPick = ["review", "changes"].includes(d.order.state);
  return (
    <section className="ox-stage" aria-label="Design">
      <div className="ox-stage__pair">
        <figure className="ox-stage__fig">
          <div className="ox-stage__art">
            <img src={current.image} alt={`${current.label}: ${d.order.pet}`} style={busy ? { opacity: 0.3 } : undefined} />
            {busy && (
              <span className="co-state co-state--busy ox-stage__busy">
                <span className="co-state__dot" aria-hidden="true" />
                Generating…
              </span>
            )}
          </div>
          <figcaption>
            <strong>{current.label}</strong> · {current.model} · {current.made} {roleTag(current)}
          </figcaption>
        </figure>
        <figure className="ox-stage__fig">
          <Mockup d={d} image={current.image} pose={pose} />
          <figcaption>
            Mockup on <strong>{d.order.variant}</strong>, the shirt {d.buyerFirst} ordered
            {onTool && (
              <button type="button" className="ox-link" onClick={() => onTool("mockup")}>
                Adjust
              </button>
            )}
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

export function BuyerPanel({ d, horizontal = false }: { d: Detail; horizontal?: boolean }) {
  const o = d.order;
  return (
    <section className={horizontal ? "ox-buyer ox-buyer--row" : "ox-buyer"} aria-label="From the buyer">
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
        <dt>Style</dt>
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
  { id: "design", label: "Design editor", icon: <MagicWandIcon aria-hidden="true" />, hint: "Refine the prompt and generate" },
  { id: "mockup", label: "Mockup", icon: <TShirtIcon aria-hidden="true" />, hint: "Template, position, size, tilt" },
  { id: "conversation", label: "Conversation", icon: <ChatCircleTextIcon aria-hidden="true" />, hint: "Messages and what they did" },
  { id: "etsy", label: "Send on Etsy", icon: <PaperPlaneTiltIcon aria-hidden="true" />, hint: "Proof, photo request or reminder" },
  { id: "printify", label: "Printify", icon: <PackageIcon aria-hidden="true" />, hint: "Print file and order" },
];
export const toolLabel = (t: ToolId) => TOOLS.find((x) => x.id === t)!.label;

/** Which tools make sense in this status. The rest show disabled with a reason. */
export function toolReason(d: Detail, t: ToolId): string | null {
  const s = d.order.state;
  if (t === "printify" && !d.printify) return "Opens once the buyer approves";
  if (t === "etsy" && d.etsy.mode === "none") return "Nothing to send right now";
  if ((t === "design" || t === "mockup") && ["printify", "in_production", "shipped"].includes(s)) return "Locked: the buyer approved this design";
  if (t === "mockup" && !d.versions.length) return "No design yet";
  return null;
}

export function ToolBody({ tool, page, pose, setPose, onDone }: { tool: ToolId; page: OrderPage; pose: Pose; setPose: (p: Pose) => void; onDone?: () => void }) {
  switch (tool) {
    case "design":
      return <DesignTool page={page} />;
    case "mockup":
      return <MockupTool page={page} pose={pose} setPose={setPose} />;
    case "conversation":
      return <ConversationTool d={page.d} />;
    case "etsy":
      return <EtsyTool page={page} pose={pose} onDone={onDone} />;
    case "printify":
      return <PrintifyTool page={page} />;
  }
}

const MODELS = [
  { id: "Nano Banana 2.1", cost: "$0.03", hint: "Closer to the style reference" },
  { id: "GPT Image 2", cost: "$0.05", hint: "Closer likeness" },
];

/** Design editor: the listing's prompt as a per-order copy, notes for this version, edit vs
 * fresh generation, and which models run. Generate adds a version to the strip. */
export function DesignTool({ page }: { page: OrderPage }) {
  const { d, current, generate, busy } = page;
  const original = promptFor(d);
  const [prompt, setPrompt] = useState(original);
  const buyerNote = d.events.find((e) => e.kind === "buyer" && e.classified === "changes");
  const [notes, setNotes] = useState(buyerNote && "text" in buyerNote ? buyerNote.text : "");
  const [mode, setMode] = useState<"edit" | "new">(current ? "edit" : "new");
  const [models, setModels] = useState<string[]>(mode === "edit" ? ["Nano Banana 2.1"] : MODELS.map((m) => m.id));
  const proofsSent = d.versions.filter((v) => v.role === "sent").length;
  const used = Math.max(0, proofsSent - 1);
  const locked = toolReason(d, "design");
  return (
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
        {current && (
          <figure>
            <img src={current.image} alt="" className="ox-refs__design" />
            <figcaption>{current.label} · starting point</figcaption>
          </figure>
        )}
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
        <span className="co-muted co-small">
          {proofsSent > 0 ? `Sending the result uses revision ${used + 1} of 2 free.` : "Free until the first proof is sent."}
        </span>
      </div>
    </div>
  );
}

const TEMPLATES = (colour: string) => [
  { id: "folded", label: `cc1717-folded · ${colour}`, photo: null as string | null, ok: true },
  { id: "fence-bay", label: "cc1717-hanging-on-fence", photo: photos.bay, ok: false },
  { id: "folded-yam", label: "cc1717-folded · Yam", photo: photos.yam, ok: false },
];

/** Mockup editor: the listing editor's position stage. Pick a template that has a photo in
 * the ordered colour, then drag, resize or tilt within the template's limits. */
export function MockupTool({ page, pose, setPose }: { page: OrderPage; pose: Pose; setPose: (p: Pose) => void }) {
  const { d, current } = page;
  const colour = d.order.variant.split(" · ")[0];
  const [tpl, setTpl] = useState("folded");
  const locked = toolReason(d, "mockup");
  if (!current) return <p className="ox-tool__locked">No design yet. The mockup opens once there is a design.</p>;
  const isDefault = pose.scale === 1 && pose.dx === 0 && pose.dy === 0 && pose.rotation === 0;
  return (
    <div className="ox-tool">
      <div className="reel ox-reel">
        <div className="reel__head">
          <span className="reel__title">Mockup template</span>
          <span className="reel__hint">Only templates with a {colour} photo match the shirt</span>
        </div>
        <div className="reel__track">
          {TEMPLATES(colour).map((t) => (
            <button
              key={t.id}
              type="button"
              className={tpl === t.id ? "rtile rtile--selected ox-rtile" : "rtile ox-rtile"}
              disabled={!t.ok}
              onClick={() => setTpl(t.id)}
              title={t.ok ? t.label : `No ${colour} photo for this template`}
            >
              <span className="rtile__face">
                <img src={t.photo ?? d.order.shirt} alt="" style={t.ok ? undefined : { opacity: 0.4 }} />
              </span>
              <span className="ox-rtile__label">{t.ok ? t.label : `No ${colour} photo`}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="preview-stage ox-pos">
        <PositionStage
          photo={d.order.shirt}
          size={{ w: 480, h: 480 }}
          artwork={current.image}
          layers={[{ id: "main", box: foldedBox, pose, label: "Design" }]}
          editing={locked ? null : "main"}
          ghost
          limits={limits}
          onChange={(_, p) => setPose(clampPose(p, limits))}
        />
      </div>
      <div className="preview-foot tp-foot">
        <span className="preview-meta">
          <span className="preview-meta__title">cc1717-folded · {colour}</span>
          <span className="preview-meta__path co-num">
            Size {pct(pose.scale)} · across {signedPct(pose.dx)} · down {signedPct(pose.dy)} · tilt {deg(pose.rotation)}
          </span>
          <span className="tp-note">Saved for this order only. The listing's own position doesn't change.</span>
        </span>
        <span className="tp-controls">
          {!isDefault && (
            <button type="button" className="tp-link" onClick={() => setPose(IDENTITY)}>
              <ArrowCounterClockwiseIcon aria-hidden="true" /> Reset to template
            </button>
          )}
        </span>
      </div>
    </div>
  );
}

const CLASS_TONE: Record<Classification, string> = { changes: "accent", approval: "ok", question: "warn", note: "neutral" };

/** Conversation timeline: Etsy messages and the app's own steps on one line. Each buyer
 * message shows how it was classified, what that did, and lets the seller correct it. */
export function ConversationTool({ d, filterable = true }: { d: Detail; filterable?: boolean }) {
  const [filter, setFilter] = useState<"all" | "messages" | "app">("all");
  const shown = d.events.filter((e) => filter === "all" || (filter === "messages" ? e.kind === "buyer" || e.kind === "seller" : e.kind !== "buyer" && e.kind !== "seller"));
  const days = [...new Set(shown.map((e) => e.day))];
  return (
    <div className="ox-tool ox-convo">
      {filterable && (
        <div className="ox-convo__bar">
          <div className="seg ox-seg" role="radiogroup" aria-label="Show">
            {(["all", "messages", "app"] as const).map((f) => (
              <button key={f} type="button" role="radio" aria-checked={filter === f} className={filter === f ? "seg-opt seg-opt--on" : "seg-opt"} onClick={() => setFilter(f)}>
                {f === "all" ? "Everything" : f === "messages" ? "Messages" : "App steps"}
              </button>
            ))}
          </div>
          <button type="button" className="btn btn-ghost" data-goto={d.order.receipt === "4270811257" ? "etsy-extension/reply-captured" : d.order.receipt === "4271093384" ? "etsy-extension/proof-ready" : undefined}>
            <ArrowSquareOutIcon aria-hidden="true" />
            Open on Etsy
          </button>
        </div>
      )}
      <Timeline d={d} days={days} events={shown} />
    </div>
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
                <TimelineItem key={i} d={d} e={e} />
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
  const versionImage = d.versions.find((v) => v.role === "sent" || v.role === "final")?.image ?? d.versions[0]?.image;
  return (
    <li className={`ox-tl__item ox-tl__item--${e.kind}`}>
      <span className="ox-tl__icon">{icon}</span>
      <div className="ox-tl__body">
        <div className="ox-tl__head">
          <span className="ox-tl__who">
            {e.kind === "buyer" ? d.order.buyer : e.kind === "seller" ? "You" : e.kind === "order" ? "Etsy" : "App"}
          </span>
          <span className="co-muted co-num">{e.time}</span>
          {e.kind === "buyer" && e.preOrder && <span className="tag">Before the order</span>}
        </div>
        {"text" in e ? <p className={e.kind === "buyer" ? "ox-tl__msg ox-tl__msg--buyer" : "ox-tl__msg"}>{e.text}</p> : <p className="ox-tl__title">{e.title}</p>}
        {"detail" in e && e.detail && <p className="ox-tl__detail">{e.detail}</p>}
        {"images" in e && e.images && (
          <div className="ox-tl__imgs">
            {e.images.map((img, i) =>
              img === "design" ? <img key={i} src={versionImage} alt="Proof design" className="ox-tl__img--design" /> :
              img === "mockup" ? <span key={i} className="ox-tl__mock"><Mockup d={d} image={versionImage!} small /></span> :
              <img key={i} src={img} alt="" className="ox-tl__img--design" />,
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

const ETSY_TITLE = { proof: "Proof for approval", photo: "Ask for a new photo", reminder: "Reminder", none: "" } as const;

/** Send on Etsy: what the extension will put in the buyer's conversation. The seller presses
 * Send on Etsy; the app never sends on its own. */
export function EtsyTool({ page, pose, onDone }: { page: OrderPage; pose: Pose; onDone?: () => void }) {
  const { d, current } = page;
  const [sent, setSent] = useState(false);
  if (d.etsy.mode === "none") return <p className="ox-tool__locked">{toolReason(d, "etsy")}.</p>;
  const isProof = d.etsy.mode === "proof";
  const goto = d.order.receipt === "4271093384" ? "etsy-extension/proof-ready" : undefined;
  return (
    <div className="ox-tool">
      <span className="ox-tool__eyebrow">{ETSY_TITLE[d.etsy.mode]} · to {d.order.buyer}</span>
      {isProof && current && (
        <div className="ox-attach">
          <figure>
            <img src={current.image} alt="" className="ox-attach__design" />
            <figcaption>proof-{d.order.receipt}.png · {current.label}</figcaption>
          </figure>
          <figure>
            <Mockup d={d} image={current.image} pose={pose} small />
            <figcaption>mockup-{d.order.variant.split(" · ")[0].toLowerCase().replace(" ", "-")}.jpg</figcaption>
          </figure>
        </div>
      )}
      <div className="field">
        <label htmlFor="ox-msg">Message</label>
        <textarea id="ox-msg" rows={isProof ? 7 : 6} defaultValue={d.etsy.message} />
        <span className="ox-help">From the shop's {d.etsy.mode} template. Edit freely.</span>
      </div>
      <div className="ox-tool__foot">
        <button type="button" className="btn btn-primary" data-goto={goto} onClick={() => { setSent(true); onDone?.(); }}>
          <ArrowSquareOutIcon aria-hidden="true" />
          Open {d.buyerFirst}'s conversation on Etsy
        </button>
        <span className="co-muted co-small">The extension attaches {isProof ? "both images and " : ""}the message. You press Send on Etsy.</span>
      </div>
      {sent && !goto && (
        <p className="ox-done">
          <CheckIcon weight="bold" aria-hidden="true" /> Opened in Chrome. The status changes when the extension sees the message sent.
        </p>
      )}
    </div>
  );
}

/** Printify: the print file and the on-hold order, provider from the garment profile. */
export function PrintifyTool({ page }: { page: OrderPage }) {
  const { d, current } = page;
  if (!d.printify) return <p className="ox-tool__locked">{toolReason(d, "printify")}. After approval the app upscales, cuts out and checks the print file, then creates an on-hold Printify order.</p>;
  const p = d.printify;
  return (
    <div className="ox-tool ox-printify">
      <figure className="ox-printify__file">
        <img src={current?.image} alt="Print file" />
        <figcaption className="co-num">{p.file}</figcaption>
      </figure>
      <dl className="ox-facts">
        <dt>Printify order</dt>
        <dd className="co-num">{p.id}</dd>
        <dt>Status</dt>
        <dd>{p.status}</dd>
        <dt>Provider</dt>
        <dd>{p.provider}</dd>
        <dt>Product</dt>
        <dd>Comfort Colors 1717 · {d.order.variant}</dd>
        <dt>Shipping</dt>
        <dd>Tracking goes to Etsy automatically when it ships</dd>
      </dl>
      <div className="ox-tool__foot">
        <button type="button" className="btn btn-primary">
          <ArrowSquareOutIcon aria-hidden="true" />
          {d.order.state === "shipped" ? "Track on UPS" : "Open in Printify"}
        </button>
        {d.order.state === "printify" && (
          <button type="button" className="btn btn-ghost">
            Cancel Printify order
          </button>
        )}
      </div>
    </div>
  );
}

export { IDENTITY, shirts };
