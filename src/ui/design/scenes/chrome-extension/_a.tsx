// Direction A, "Popover": an icon in Etsy's reply-box toolbar opens a compact card that floats
// over the thread, like Etsy's own quick replies. It closes on Insert; small callouts on the
// tool carry inserted and sent, and the icon's dot carries the status at rest.
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { ArrowUUpLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowUUpLeft";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { PaperclipIcon } from "@phosphor-icons/react/dist/csr/Paperclip";
import { PlugIcon } from "@phosphor-icons/react/dist/csr/Plug";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import type { ReactNode } from "react";
import { lenaReply, marcoReply, statusFor, type State } from "./_fixtures";
import { AppMark, ProofImage, frameId, priceText, proofText, useOrder, type Slots } from "./_page";
import { Popup } from "./_popup";
import "./_a.css";

const V = "a-popover";
const go = (s: State) => frameId(s, V);

const TAG = { needs: "tag tag-accent", waiting: "tag tag-accent-2", done: "tag tag-neutral", off: "tag xa-tag-off" };

function Tool({ state, open }: { state: State; open: boolean }) {
  const { tone, label } = statusFor(state);
  return (
    <button
      type="button"
      className={open ? "xa-tool is-open" : "xa-tool"}
      aria-label={`Studio assist: ${label}`}
      aria-expanded={open}
      data-goto={open ? go("closed") : go("ready")}
    >
      <AppMark size={20} />
      <span className={`cx-dot cx-dot--${tone} xa-tool__dot`} aria-hidden="true" />
    </button>
  );
}

function Card({ state, title, children, foot = true }: { state: State; title: ReactNode; children: ReactNode; foot?: boolean }) {
  const order = useOrder();
  const { tone, label } = statusFor(state);
  return (
    <section className="xa-pop cx-ours" role="dialog" aria-label="Studio assist">
      <header className="xa-pop__head">
        <span className={TAG[tone]}>{label}</span>
        <span className="cx-muted xa-pop__num">#{order.receipt}</span>
        <button type="button" className="cx-iconbtn" aria-label="Close" data-goto={go("closed")}>
          <XIcon size={14} weight="bold" />
        </button>
      </header>
      <h3 className="xa-pop__title">{title}</h3>
      <div className="xa-pop__body">{children}</div>
      {foot && (
        <footer className="xa-pop__foot">
          <span className="cx-muted">Nothing sends until you press Send</span>
          <button type="button" className="cx-iconbtn" title="Capture thread" aria-label="Capture thread">
            <ArrowsClockwiseIcon size={15} />
          </button>
          <button type="button" className="cx-iconbtn" title="Open order in app" aria-label="Open order in app">
            <ArrowSquareOutIcon size={15} />
          </button>
        </footer>
      )}
    </section>
  );
}

function Callout({ tone, children }: { tone: "ok" | "info"; children: ReactNode }) {
  return <div className={`xa-callout xa-callout--${tone} cx-ours`} role="status">{children}</div>;
}

function Thumbs() {
  return (
    <div className="xa-thumbs">
      <div className="cx-thumb xa-thumb"><ProofImage kind="design" /></div>
      <div className="cx-thumb xa-thumb"><ProofImage kind="mockup" /></div>
      <div className="xa-thumbs__meta">
        <span>Design and mockup</span>
        <button type="button" className="cx-link">Change in app</button>
      </div>
    </div>
  );
}

function Content({ state }: { state: State }) {
  switch (state) {
    case "ready":
      return (
        <Card state="ready" title="Biscuit's proof is ready">
          <Thumbs />
          <p className="cx-quote xa-msg">{proofText}</p>
          <button type="button" className="btn btn-primary xa-wide" data-goto={go("inserted")}>
            <PaperclipIcon size={16} weight="bold" />
            Insert into reply
          </button>
        </Card>
      );
    case "inserted":
      return (
        <Callout tone="ok">
          <CheckCircleIcon size={18} weight="fill" className="xa-callout__icon" />
          <span>
            <strong>Proof added to your reply.</strong> Read it over, then press Send.
          </span>
          <button type="button" className="cx-link" data-goto={go("ready")}>
            <ArrowUUpLeftIcon size={14} weight="bold" />
            Undo
          </button>
        </Callout>
      );
    case "sent":
      return (
        <Callout tone="info">
          <CheckIcon size={16} weight="bold" className="xa-callout__icon" />
          <span>
            <strong>Sent 3:14 PM, logged in the app.</strong> Waiting for Hannah. It prints anyway after 48 hours without a reply.
          </span>
          <button type="button" className="cx-iconbtn" aria-label="Dismiss" data-goto={go("closed")}>
            <XIcon size={13} weight="bold" />
          </button>
        </Callout>
      );
    case "reply":
      return (
        <Card state="reply" title="Marco asked for a change">
          <blockquote className="cx-quote">“{marcoReply}”</blockquote>
          <div className="xa-read">
            <span className="cx-muted">Read as</span>
            <span className="tag tag-neutral">Changes requested</span>
            <span className="xa-read__fix">
              Wrong? <button type="button" className="cx-link">Approval</button>
              <button type="button" className="cx-link">Question</button>
            </span>
          </div>
          <p className="xa-next">Revision 1 of 2 free is ready to review in the app.</p>
          <button type="button" className="btn btn-primary xa-wide">
            Review revision in app
            <ArrowSquareOutIcon size={15} weight="bold" />
          </button>
        </Card>
      );
    case "extra":
      return (
        <Card state="extra" title="Lena wants a 4th revision">
          <blockquote className="cx-quote">“{lenaReply}”</blockquote>
          <p className="cx-muted xa-gap0">Revisions 1–3 were free. Reply with the price before making it.</p>
          <p className="cx-quote xa-msg xa-msg--short">{priceText}</p>
          <button type="button" className="btn btn-primary xa-wide">
            <PaperclipIcon size={16} weight="bold" />
            Insert price reply · $5.50
          </button>
          <ol className="cx-steps">
            <li className="is-now">Send the price reply</li>
            <li>Make a $5.50 custom order in this conversation</li>
            <li>Once Lena pays, press Make it anyway in the app</li>
          </ol>
        </Card>
      );
    case "offline":
      return (
        <Card state="offline" title="Can't reach the app" foot={false}>
          <div className="xa-off">
            <PlugIcon size={20} />
            <span>
              Nothing answered at <strong>localhost:8000</strong>. Start the app on this computer, then try again. Etsy works as normal meanwhile.
            </span>
          </div>
          <div className="xa-row">
            <button type="button" className="btn btn-primary" data-goto={go("ready")}>Try again</button>
            <button type="button" className="btn btn-secondary" data-goto={go("popup")}>Settings</button>
          </div>
        </Card>
      );
    case "outdated":
      return (
        <Card state="outdated" title="Updating to the app's build" foot={false}>
          <div className="xa-progress" aria-hidden="true"><span /></div>
          <p className="xa-gap0">
            The app has a newer extension build, so this one is reloading. It takes a few seconds and keeps your reply as it is.
          </p>
          <p className="cx-muted xa-gap0">Build 2026.12.03-4 → 2026.12.03-6</p>
        </Card>
      );
    default:
      return null;
  }
}

export function slotsA(state: State): Slots {
  const open = !["closed", "popup", "inserted", "sent"].includes(state);
  return {
    tool: <Tool state={state} open={open} />,
    over: state === "inserted" || state === "sent" ? <Content state={state} /> : undefined,
    anchored:
      state === "inserted" || state === "sent" ? undefined : state === "closed" ? (
        <div className="xa-tip cx-ours" role="tooltip">Studio assist · Proof ready to insert</div>
      ) : state === "popup" ? null : (
        <Content state={state} />
      ),
    popup: state === "popup" ? <Popup variant="a" closeGoto={go("closed")} /> : undefined,
    popupGoto: go("popup"),
    closeGoto: go("closed"),
    sendGoto: state === "inserted" ? go("sent") : undefined,
    inboxGoto: go,
  };
}
