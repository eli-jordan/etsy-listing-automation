// Studio assist in Etsy's reply box (interactions, *Etsy extension*; marver board
// chrome-extension, direction B "Tray"). A status chip in the reply box's toolbar names the
// order's state and opens a tray just above the box: the proof and the message it fills, the
// buyer's captured reply, or a price reply. After Insert the tray is one line with Undo; after
// Send, one line saying the app logged it. Where Etsy's reply box isn't one it knows, the same
// pieces float as a panel at the top of the page.
import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { ExtensionOrder } from "../api";
import { AppMark, Icon, clock } from "../shared";
import { useAssist, type AssistState } from "./useAssist";

// The reply's reading in either record's vocabulary: the custom order's before it ships, the
// follow-up's check-in after.
type Reading = NonNullable<NonNullable<ExtensionOrder["reply"]>["classification"]>;
const CLASSIFIED: Record<Reading, string> = {
  approval: "Approval",
  changes: "Changes requested",
  question: "Question",
  note: "Note",
  happy: "Happy",
  unhappy: "Not happy",
  unclear: "Unclear",
};

type Tone = "needs" | "waiting" | "done" | "off";
const TONE: Record<ExtensionOrder["group"], Tone> = { needs_you: "needs", waiting: "waiting", done: "done" };

/** The chip's words and colour: the order's status, or what the assist is doing. */
function status(a: AssistState): { label: string; tone: Tone } {
  const { shown } = a;
  if (!shown?.ok) return { label: updating(a) ? "Updating" : "Not connected", tone: "off" };
  if (a.inserted) return { label: shown.order.attachments.length ? "Proof in reply" : "Message in reply", tone: "needs" };
  return { label: shown.order.label, tone: TONE[shown.order.group] };
}

const updating = (a: AssistState) => !a.shown?.ok && /out of date|updating/i.test(a.shown?.error ?? "");

/** Open on its own when there is something to insert or a reply to read. */
const worthOpening = (order: ExtensionOrder) => !!order.message || order.state === "reply_captured";

export function Assist({ receipt, chipRoot }: { receipt: number; chipRoot: HTMLElement | null }) {
  const a = useAssist(receipt);
  const [chosen, setChosen] = useState<boolean | null>(null);
  if (!a.shown || (!a.shown.ok && a.shown.notCustom)) return null;
  const order = a.shown.ok ? a.shown.order : null;
  const open = chosen ?? (order ? worthOpening(order) : false);
  const { label, tone } = status(a);

  const chip = (
    <button
      type="button"
      className={`sa-chip sa-chip--${tone}`}
      aria-expanded={open}
      aria-label={`Studio assist: ${label}`}
      title={open ? "Hide Studio assist" : "Show Studio assist"}
      onClick={() => setChosen(!open)}
    >
      <AppMark size={11} />
      <span className="sa-chip__label">{label}</span>
      <Icon name={open ? "caretDown" : "caretUp"} size={12} />
    </button>
  );
  const body = <Body a={a} order={order} open={open} close={() => setChosen(false)} />;

  if (!chipRoot) {
    return (
      <section className="sa-root sa-floating" aria-label="Studio assist">
        <div className="sa-floating__head">{chip}</div>
        {body}
      </section>
    );
  }
  return (
    <div className="sa-root" aria-label="Studio assist">
      {createPortal(chip, chipRoot)}
      {body}
    </div>
  );
}

function Body({ a, order, open, close }: { a: AssistState; order: ExtensionOrder | null; open: boolean; close: () => void }) {
  const { shown } = a;
  if (!shown) return null;
  if (!shown.ok) {
    return updating(a) ? (
      <Strip tone="info" icon={<span className="sa-spin" aria-hidden="true" />}>
        <span><strong>Updating to the app's build.</strong> A few seconds; your reply stays as it is.</span>
      </Strip>
    ) : (
      <Strip tone="off" icon={<Icon name="plug" size={16} />}>
        <span><strong>Can't reach the app</strong> at {shown.appUrl.replace(/^https?:\/\//, "")}. {shown.error}</span>
        <button type="button" className="sa-link" onClick={() => void a.reload()}>Try again</button>
      </Strip>
    );
  }
  if (!order) return null;
  return (
    <>
      {a.error && (
        <Strip tone="off" role="alert" icon={<Icon name="alert" size={16} />}>
          <span>{a.error}</span>
          <button type="button" className="sa-iconbtn" aria-label="Dismiss" onClick={a.dismissError}><Icon name="close" size={13} /></button>
        </Strip>
      )}
      {shown.updated && <Strip tone="info" icon={<Icon name="check" />}><span>Updated to the app's latest build.</span></Strip>}
      {a.inserted ? (
        <Strip tone="ok" icon={<Icon name="check" size={16} />}>
          <span>
            <strong>Added to your reply:</strong>{" "}
            {a.inserted.names.length ? `${a.inserted.names.length} images and the message` : `the message, ${a.inserted.lines} lines`}. Edit freely, then press Send.
          </span>
          <button type="button" className="sa-link" title="Removes the attachments and the text" onClick={a.undo}>
            <Icon name="undo" size={14} />Undo
          </button>
        </Strip>
      ) : a.sentAt ? (
        <Strip tone="info" icon={<Icon name="check" size={16} />}>
          <span><strong>Sent {clock(a.sentAt)}</strong> and logged in the app.{order.next && ` ${order.next}.`}</span>
          <button type="button" className="sa-link" onClick={a.dismissSent}>OK</button>
        </Strip>
      ) : (
        open && <Tray a={a} order={order} close={close} />
      )}
    </>
  );
}

function Strip({ tone, icon, role = "status", children }: { tone: "ok" | "info" | "off"; icon: ReactNode; role?: "status" | "alert"; children: ReactNode }) {
  return (
    <div className={`sa-strip sa-strip--${tone}`} role={role}>
      {icon}
      {children}
    </div>
  );
}

function Tray({ a, order, close }: { a: AssistState; order: ExtensionOrder; close: () => void }) {
  const toApp = () => a.openApp(order.order_url);
  return (
    <section className="sa-tray">
      <header className="sa-tray__head">
        <span className="sa-tray__title">{order.next || order.label}</span>
        <span className="sa-muted sa-num">#{order.receipt}</span>
        <button type="button" className="sa-iconbtn" title="Capture thread" aria-label="Capture thread" disabled={a.busy} onClick={() => void a.capture()}>
          <Icon name="refresh" />
        </button>
        <button type="button" className="sa-iconbtn" title="Open order in app" aria-label="Open order in app" onClick={toApp}>
          <Icon name="external" />
        </button>
        <button type="button" className="sa-iconbtn" title="Hide" aria-label="Hide" onClick={close}>
          <Icon name="caretDown" />
        </button>
      </header>
      {order.message ? <ToInsert a={a} order={order} message={order.message} /> : order.state === "reply_captured" && order.reply ? (
        <div className="sa-grid sa-grid--reply">
          <blockquote className="sa-quote">“{order.reply.text}”</blockquote>
          <div className="sa-read">
            <div>
              <span className="sa-muted">Read as </span>
              {order.reply.classification ? <span className="tag">{CLASSIFIED[order.reply.classification]}</span> : <span className="sa-muted">being read…</span>}
            </div>
            {order.reply.action && <div className="sa-strong">{order.reply.action}</div>}
            <div className="sa-muted">
              Read it wrong? <button type="button" className="sa-link" onClick={toApp}>Change it on the order page</button>
            </div>
          </div>
          <div className="sa-act">
            <button type="button" className="btn-primary" onClick={toApp}>Open order in app<Icon name="external" size={14} /></button>
          </div>
        </div>
      ) : (
        <div className="sa-line">
          <span>Nothing to send right now. {order.label}.</span>
          <button type="button" className="sa-link" onClick={toApp}>Open order in app</button>
        </div>
      )}
    </section>
  );
}

const INSERT: Partial<Record<NonNullable<ExtensionOrder["message"]>["kind"], string>> = {
  "extra-revision-price": "Insert price reply",
};

function ToInsert({ a, order, message }: { a: AssistState; order: ExtensionOrder; message: NonNullable<ExtensionOrder["message"]> }) {
  const images = order.attachments.length;
  const label = images ? "Insert proof" : INSERT[message.kind] ?? "Insert message";
  return (
    <>
      <div className={images ? "sa-grid" : "sa-grid sa-grid--text"}>
        {images > 0 && (
          <div className="sa-thumbs">
            {a.files.map((file) => (
              <img key={file.name} src={file.dataUrl} alt={file.name} />
            ))}
          </div>
        )}
        <p className="sa-msg">{message.text}</p>
        <div className="sa-act">
          <button type="button" className="btn-primary" disabled={a.busy || a.files.length < images} onClick={() => void a.insert(order)}>
            <Icon name="paperclip" size={15} />
            {a.busy ? "Inserting…" : label}
          </button>
          <button type="button" className="sa-link" onClick={() => a.openApp(order.order_url)}>Change in app</button>
        </div>
      </div>
      {message.kind === "extra-revision-price" && (
        <ol className="sa-steps">
          <li className="is-now">Send the price reply</li>
          <li>Make a custom order for it in this conversation</li>
          <li>Once paid, press Make it anyway in the app</li>
        </ol>
      )}
    </>
  );
}
