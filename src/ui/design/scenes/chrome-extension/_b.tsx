// Direction B, "Tray": the tool is a status chip in Etsy's reply-box toolbar that names the order's
// state in words. It opens a wide tray inside the reply box, right above the text it will fill,
// and shrinks to a one-line strip once the proof is in.
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { ArrowUUpLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowUUpLeft";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CaretUpIcon } from "@phosphor-icons/react/dist/csr/CaretUp";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { PaperclipIcon } from "@phosphor-icons/react/dist/csr/Paperclip";
import { PlugIcon } from "@phosphor-icons/react/dist/csr/Plug";
import type { ReactNode } from "react";
import { lenaReply, marcoReply, statusFor, type State } from "./_fixtures";
import { AppMark, ProofImage, frameId, priceText, proofText, useOrder, type Slots } from "./_page";
import { Popup } from "./_popup";
import "./_b.css";

const V = "b-tray";
const go = (s: State) => frameId(s, V);

const CHIP: Partial<Record<State, string>> = { closed: "Proof ready", ready: "Proof ready", popup: "Proof ready", inserted: "Proof in reply", outdated: "Updating" };

function Tool({ state, open }: { state: State; open: boolean }) {
  const { tone, label } = statusFor(state);
  return (
    <button type="button" className={`xb-chip xb-chip--${tone}`} aria-expanded={open} data-goto={open ? go("closed") : go("ready")}>
      <AppMark size={18} />
      <span>{CHIP[state] ?? label}</span>
      {open ? <CaretDownIcon size={12} weight="bold" /> : <CaretUpIcon size={12} weight="bold" />}
    </button>
  );
}

function Tray({ title, children, tone = "plain" }: { title: ReactNode; children: ReactNode; tone?: "plain" | "off" }) {
  const order = useOrder();
  return (
    <section className={`xb-tray xb-tray--${tone} cx-ours`} aria-label="Studio assist">
      <header className="xb-tray__head">
        <span className="xb-tray__title">{title}</span>
        <span className="cx-muted xb-num">#{order.receipt}</span>
        <button type="button" className="cx-iconbtn" title="Capture thread" aria-label="Capture thread"><ArrowsClockwiseIcon size={15} /></button>
        <button type="button" className="cx-iconbtn" title="Open order in app" aria-label="Open order in app"><ArrowSquareOutIcon size={15} /></button>
        <button type="button" className="cx-iconbtn" title="Close" aria-label="Close" data-goto={go("closed")}><CaretDownIcon size={15} weight="bold" /></button>
      </header>
      {children}
    </section>
  );
}

function Strip({ tone, children }: { tone: "ok" | "info" | "off"; children: ReactNode }) {
  return <div className={`xb-strip xb-strip--${tone} cx-ours`} role="status">{children}</div>;
}

function Content({ state }: { state: State }) {
  switch (state) {
    case "ready":
      return (
        <Tray title="Biscuit's proof, ready to send">
          <div className="xb-grid">
            <div className="xb-thumbs">
              <div className="cx-thumb"><ProofImage kind="design" /></div>
              <div className="cx-thumb"><ProofImage kind="mockup" /></div>
            </div>
            <p className="xb-msg">{proofText}</p>
            <div className="xb-act">
              <button type="button" className="btn btn-primary" data-goto={go("inserted")}>
                <PaperclipIcon size={16} weight="bold" />
                Insert proof
              </button>
              <button type="button" className="cx-link">Change in app</button>
            </div>
          </div>
        </Tray>
      );
    case "inserted":
      return (
        <Strip tone="ok">
          <CheckCircleIcon size={17} weight="fill" />
          <span><strong>Added below:</strong> 2 images and the message. Edit freely, then press Send.</span>
          <button type="button" className="cx-link" data-goto={go("ready")}><ArrowUUpLeftIcon size={14} weight="bold" />Undo</button>
        </Strip>
      );
    case "sent":
      return (
        <Strip tone="info">
          <CheckIcon size={16} weight="bold" />
          <span><strong>Proof sent 3:14 PM</strong> and logged in the app. Waiting for Hannah; it prints anyway after 48 hours.</span>
          <button type="button" className="cx-link" data-goto={go("closed")}>OK</button>
        </Strip>
      );
    case "reply":
      return (
        <Tray title="Marco asked for a change">
          <div className="xb-grid xb-grid--reply">
            <blockquote className="cx-quote xb-quote">“{marcoReply}”</blockquote>
            <div className="xb-read">
              <div><span className="cx-muted">Read as </span><span className="tag tag-neutral">Changes requested</span></div>
              <div className="xb-strong">Revision 1 of 2 free is ready to review.</div>
              <div className="cx-muted">Wrong? <button type="button" className="cx-link">Approval</button> · <button type="button" className="cx-link">Question</button></div>
            </div>
            <div className="xb-act">
              <button type="button" className="btn btn-primary">Review in app<ArrowSquareOutIcon size={15} weight="bold" /></button>
            </div>
          </div>
        </Tray>
      );
    case "extra":
      return (
        <Tray title="Lena wants a 4th revision · past the free ones">
          <div className="xb-grid xb-grid--extra">
            <blockquote className="cx-quote xb-quote">“{lenaReply}”</blockquote>
            <p className="xb-msg">{priceText}</p>
            <div className="xb-act">
              <button type="button" className="btn btn-primary"><PaperclipIcon size={16} weight="bold" />Insert price reply</button>
              <span className="cx-muted">$5.50, set in Settings</span>
            </div>
          </div>
          <ol className="cx-steps xb-steps">
            <li className="is-now">Send the price reply</li>
            <li>Make a $5.50 custom order here</li>
            <li>Once paid, Make it anyway in the app</li>
          </ol>
        </Tray>
      );
    case "offline":
      return (
        <Strip tone="off">
          <PlugIcon size={17} />
          <span><strong>Can't reach the app</strong> at localhost:8000. Start it on this computer, then try again.</span>
          <button type="button" className="cx-link" data-goto={go("ready")}>Try again</button>
          <button type="button" className="cx-link" data-goto={go("popup")}>Settings</button>
        </Strip>
      );
    case "outdated":
      return (
        <Strip tone="info">
          <span className="xb-spin" aria-hidden="true" />
          <span><strong>Updating to the app's build.</strong> A few seconds; your reply stays as it is.</span>
        </Strip>
      );
    default:
      return null;
  }
}

export function slotsB(state: State): Slots {
  const open = ["ready", "reply", "extra"].includes(state);
  return {
    tool: <Tool state={state} open={open} />,
    tray: <Content state={state} />,
    popup: state === "popup" ? <Popup variant="b" closeGoto={go("closed")} /> : undefined,
    popupGoto: go("popup"),
    closeGoto: go("closed"),
    sendGoto: state === "inserted" ? go("sent") : undefined,
    inboxGoto: go,
  };
}
