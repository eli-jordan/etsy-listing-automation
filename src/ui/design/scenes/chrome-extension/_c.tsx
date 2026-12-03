// Direction C, "Side sheet": an "Assist" button in Etsy's reply-box toolbar slides a full-height
// sheet over Etsy's right sidebar. It never covers the thread or the reply box, so it can stay
// open while the seller works, with room for the order's stage, the next step and the thread log.
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { ArrowUUpLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowUUpLeft";
import { ArrowDownLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowDownLeft";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { PaperclipIcon } from "@phosphor-icons/react/dist/csr/Paperclip";
import { PlugIcon } from "@phosphor-icons/react/dist/csr/Plug";
import { PushPinIcon } from "@phosphor-icons/react/dist/csr/PushPin";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import type { ReactNode } from "react";
import { lenaReply, marcoReply, statusFor, type State } from "./_fixtures";
import { AppMark, ProofImage, frameId, priceText, proofText, useOrder, type Slots } from "./_page";
import { Popup } from "./_popup";
import "./_c.css";

const V = "c-sheet";
const go = (s: State) => frameId(s, V);

const TAG = { needs: "tag tag-accent", waiting: "tag tag-accent-2", done: "tag tag-neutral", off: "tag xc-tag-off" };
const STAGES = ["Photo", "Proof", "Approval", "Printing", "Shipped"];
const STAGE: Partial<Record<State, number>> = { sent: 2, extra: 2 };

function Tool({ state, open }: { state: State; open: boolean }) {
  const { tone } = statusFor(state);
  return (
    <button type="button" className={open ? "xc-tool is-open" : "xc-tool"} aria-expanded={open} data-goto={open ? go("closed") : go("ready")}>
      <AppMark size={18} />
      Assist
      <span className={`cx-dot cx-dot--${tone}`} aria-hidden="true" />
    </button>
  );
}

type Log = { t: string; text: ReactNode; ok?: boolean };

function Sheet({ state, children, log }: { state: State; children: ReactNode; log?: Log[] }) {
  const order = useOrder();
  const { tone, label } = statusFor(state);
  const stage = STAGE[state] ?? 1;
  const off = tone === "off";
  return (
    <aside className="xc-sheet cx-ours" aria-label="Studio assist">
      <header className="xc-head">
        <AppMark size={22} />
        <span className="xc-head__title">Studio assist</span>
        <button type="button" className="cx-iconbtn is-on" title="Keep open on every conversation" aria-label="Pinned"><PushPinIcon size={15} weight="fill" /></button>
        <button type="button" className="cx-iconbtn" aria-label="Close" data-goto={go("closed")}><XIcon size={15} weight="bold" /></button>
      </header>
      <div className="xc-order">
        <div className="xc-order__top">
          <span className="xc-order__who">{order.buyer}</span>
          <span className="cx-muted xc-num">#{order.receipt}</span>
        </div>
        <div className="xc-order__line">
          <span className={TAG[tone]}>{label}</span>
          <span className="cx-muted">{order.listing} · {order.variant}</span>
        </div>
        {!off && (
          <ol className="xc-stages" aria-label="Stage">
            {STAGES.map((s, i) => (
              <li key={s} className={i < stage ? "is-done" : i === stage ? "is-now" : ""}>{s}</li>
            ))}
          </ol>
        )}
      </div>
      <div className="xc-next">{children}</div>
      {log && (
        <div className="xc-log">
          <div className="xc-log__title">In this thread</div>
          <ol>
            {log.map((l, i) => (
              <li key={i}>
                <span className="xc-log__t">{l.t}</span>
                <span>{l.text}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
      <footer className="xc-foot">
        <span className={`cx-dot cx-dot--${off ? "off" : "waiting"}`} aria-hidden="true" />
        <span className="cx-muted">{off ? "Not connected" : "Connected · thread captured 2 min ago"}</span>
        {!off && <button type="button" className="cx-link"><ArrowsClockwiseIcon size={13} weight="bold" />Capture</button>}
      </footer>
    </aside>
  );
}

const hannahLog: Log[] = [
  { t: "Dec 1", text: "Order placed, photo checked" },
  { t: "Today", text: "Proof picked in the app: version 2" },
];

function Content({ state }: { state: State }) {
  switch (state) {
    case "ready":
      return (
        <Sheet state="ready" log={hannahLog}>
          <h3 className="xc-h">Send Hannah her proof</h3>
          <div className="xc-imgs">
            <div className="cx-thumb"><ProofImage kind="design" /></div>
            <div className="cx-thumb"><ProofImage kind="mockup" /></div>
          </div>
          <p className="cx-quote xc-msg">{proofText}</p>
          <button type="button" className="btn btn-primary xc-wide" data-goto={go("inserted")}><PaperclipIcon size={16} weight="bold" />Insert proof into reply</button>
          <button type="button" className="cx-link xc-center">Change proof or message in app</button>
        </Sheet>
      );
    case "inserted":
      return (
        <Sheet state="inserted" log={hannahLog}>
          <h3 className="xc-h">Check it, then press Send</h3>
          <ul className="cx-check">
            <li><CheckIcon size={14} weight="bold" />proof-4271093384.png attached</li>
            <li><CheckIcon size={14} weight="bold" />mockup-ivory.jpg attached</li>
            <li><CheckIcon size={14} weight="bold" />Message filled, 6 lines</li>
          </ul>
          <div className="xc-pointer"><ArrowDownLeftIcon size={18} weight="bold" />In the reply box. You can still edit it.</div>
          <button type="button" className="btn btn-secondary xc-wide" data-goto={go("ready")}><ArrowUUpLeftIcon size={15} weight="bold" />Undo insert</button>
        </Sheet>
      );
    case "sent":
      return (
        <Sheet state="sent" log={[...hannahLog, { t: "3:14 PM", text: <><strong>Proof sent</strong>, logged in the app</> }]}>
          <h3 className="xc-h">Waiting for Hannah</h3>
          <p className="xc-p">Her reply is captured when it arrives, here or by the hourly check. With no reply in 48 hours, it prints anyway and the app drafts a printing notice.</p>
          <div className="xc-imgs xc-imgs--sm">
            <div className="cx-thumb"><ProofImage kind="design" /></div>
            <div className="cx-thumb"><ProofImage kind="mockup" /></div>
          </div>
        </Sheet>
      );
    case "reply":
      return (
        <Sheet
          state="reply"
          log={[
            { t: "Dec 2", text: "Proof sent" },
            { t: "11:02 AM", text: <>Marco replied, read as <strong>Changes requested</strong></> },
            { t: "11:04 AM", text: "Revision 1 made" },
          ]}
        >
          <h3 className="xc-h">Review revision 1 of 2</h3>
          <blockquote className="cx-quote">“{marcoReply}”</blockquote>
          <div className="xc-read">
            <span className="cx-muted">Read as</span>
            <span className="tag tag-neutral">Changes requested</span>
          </div>
          <div className="cx-muted">Read it wrong? <button type="button" className="cx-link">Mark as approval</button> · <button type="button" className="cx-link">Mark as question</button></div>
          <button type="button" className="btn btn-primary xc-wide">Review revision in app<ArrowSquareOutIcon size={15} weight="bold" /></button>
        </Sheet>
      );
    case "extra":
      return (
        <Sheet state="extra">
          <h3 className="xc-h">Reply with the price</h3>
          <blockquote className="cx-quote">“{lenaReply}”</blockquote>
          <p className="cx-muted xc-m0">Revision 4. Revisions 1–3 were free.</p>
          <p className="cx-quote xc-msg xc-msg--short">{priceText}</p>
          <button type="button" className="btn btn-primary xc-wide"><PaperclipIcon size={16} weight="bold" />Insert price reply · $5.50</button>
          <ol className="cx-steps">
            <li className="is-now">Send the price reply</li>
            <li>Make a $5.50 custom order in this conversation</li>
            <li><span>Once Lena pays, press <strong>Make it anyway</strong> in the app</span></li>
          </ol>
        </Sheet>
      );
    case "offline":
      return (
        <Sheet state="offline">
          <div className="xc-off"><PlugIcon size={26} /></div>
          <h3 className="xc-h">Can't reach the app</h3>
          <p className="xc-p">Nothing answered at <strong>localhost:8000</strong>. Start the app on this computer, then try again. Etsy works as normal meanwhile; replies are captured once it's back.</p>
          <button type="button" className="btn btn-primary xc-wide" data-goto={go("ready")}>Try again</button>
          <button type="button" className="cx-link xc-center" data-goto={go("popup")}>Change the app URL</button>
        </Sheet>
      );
    case "outdated":
      return (
        <Sheet state="outdated">
          <h3 className="xc-h">Updating the extension</h3>
          <div className="xc-progress" aria-hidden="true"><span /></div>
          <p className="xc-p">The app has a newer build (2026.12.03-6), so the extension is reloading to match. It takes a few seconds and keeps your reply as it is.</p>
        </Sheet>
      );
    default:
      return null;
  }
}

export function slotsC(state: State): Slots {
  return {
    tool: <Tool state={state} open={!["closed", "popup"].includes(state)} />,
    sheet: <Content state={state} />,
    popup: state === "popup" ? <Popup variant="c" closeGoto={go("closed")} /> : undefined,
    popupGoto: go("popup"),
    closeGoto: go("closed"),
    sendGoto: state === "inserted" ? go("sent") : undefined,
    inboxGoto: go,
  };
}
