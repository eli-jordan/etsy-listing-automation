// The stand-in Etsy conversation page for the fly-out directions. Etsy's reply box carries our
// tool; each direction fills one of the slots: `anchored` (a popover over the tool), `tray`
// (inside the reply box), `sheet` (over Etsy's right sidebar) and `popup` (the toolbar popup).
import { ArchiveIcon } from "@phosphor-icons/react/dist/csr/Archive";
import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { BellIcon } from "@phosphor-icons/react/dist/csr/Bell";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { EnvelopeSimpleIcon } from "@phosphor-icons/react/dist/csr/EnvelopeSimple";
import { ImageIcon } from "@phosphor-icons/react/dist/csr/Image";
import { LightningIcon } from "@phosphor-icons/react/dist/csr/Lightning";
import { LockSimpleIcon } from "@phosphor-icons/react/dist/csr/LockSimple";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { PuzzlePieceIcon } from "@phosphor-icons/react/dist/csr/PuzzlePiece";
import { StarIcon } from "@phosphor-icons/react/dist/csr/Star";
import { TagIcon } from "@phosphor-icons/react/dist/csr/Tag";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import type { ReactNode } from "react";
import { ProofMockup } from "../custom-orders/_parts";
import { AppMark, OrderProvider, ProofImage, useOrder } from "../etsy-extension/_parts";
import { convoFor, proofText, priceText, threadFor, type DayGroup, type State } from "./_fixtures";
import "./_page.css";

export { AppMark, ProofImage, useOrder };

export const SCENE = "chrome-extension";
/** A frame id in this scene: the state's folder and the direction's variant file. */
export const frameId = (state: State, variant: string) => `${SCENE}/${state}/${variant}`;

const INBOX = [
  { name: "Lena K.", excerpt: "Could Biscuit's bandana be blue instead of red?", time: "10:12 AM", state: "extra" as State },
  { name: "Marco T.", excerpt: "Can her eyes be greener like the photo?", time: "11:02 AM", state: "reply" as State },
  { name: "Hannah R.", excerpt: "Just ordered the western tee for my husband's birthday…", time: "Dec 1", state: "ready" as State },
  { name: "Priya S.", excerpt: "Thank you so much, it arrived today!", time: "Nov 28", state: null },
];

function Chrome({ popupGoto, popupOpen, children }: { popupGoto: string; popupOpen: boolean; children: ReactNode }) {
  const order = useOrder();
  return (
    <div className="ch">
      <div className="ch-tabs">
        <div className="ch-tab">
          <span className="ch-favicon" aria-hidden="true" />
          <span className="ch-tab__title">Messages · {order.buyer}</span>
          <XIcon size={12} weight="bold" className="ch-tab__close" />
        </div>
        <div className="ch-tab ch-tab--bg">
          <span className="ch-favicon ch-favicon--app" aria-hidden="true" />
          <span className="ch-tab__title">Orders · Listings</span>
        </div>
      </div>
      <div className="ch-bar">
        <span className="ch-icon"><ArrowLeftIcon size={16} /></span>
        <span className="ch-icon ch-icon--off"><ArrowRightIcon size={16} /></span>
        <span className="ch-icon"><ArrowClockwiseIcon size={16} /></span>
        <div className="ch-omni">
          <LockSimpleIcon size={13} weight="bold" />
          <span>etsy.com<span className="ch-omni__path">/messages/{order.conversationId}</span></span>
          <StarIcon size={14} className="ch-omni__star" />
        </div>
        <button type="button" className={popupOpen ? "ch-ext ch-ext--active" : "ch-ext"} data-goto={popupGoto} aria-label="Studio assist" title="Studio assist">
          <AppMark size={20} />
          <span className="ch-ext__badge">2</span>
        </button>
        <span className="ch-icon"><PuzzlePieceIcon size={16} /></span>
        <span className="ch-avatar" aria-hidden="true">E</span>
      </div>
      <div className="ch-viewport">{children}</div>
    </div>
  );
}

function Thread({ groups }: { groups: DayGroup[] }) {
  const order = useOrder();
  return (
    <div className="bd-thread">
      {groups.map((g) => (
        <div key={g.date} className="bd-day">
          <div className="bd-date">{g.date}</div>
          {g.messages.map((m, i) => (
            <div key={i} className={`bd-msg bd-msg--${m.from}`}>
              {m.from === "buyer" && <span className="bd-avatar" aria-hidden="true">{order.buyerInitial}</span>}
              <div className="bd-msg__col">
                {m.images && (
                  <div className="bd-msg__images">
                    {m.images.map((k) => (
                      <div key={k} className="bd-msg__image"><ProofImage kind={k as "design" | "mockup"} /></div>
                    ))}
                  </div>
                )}
                <div className="bd-bubble">{m.text}</div>
                <div className="bd-time">{m.time}</div>
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function Sidebar() {
  const order = useOrder();
  return (
    <aside className="bd-side">
      <div className="bd-buyer">
        <span className="bd-avatar bd-avatar--lg" aria-hidden="true">{order.buyerInitial}</span>
        <div>
          <div className="bd-buyer__name">{order.buyer}</div>
          <div className="bd-muted">{order.buyerPlace}</div>
        </div>
      </div>
      <div className="bd-order">
        <div className="bd-order__head">
          <span>{order.ordered}</span>
          <a className="bd-link">#{order.receipt}</a>
        </div>
        <div className="bd-order__item">
          <div className="bd-order__thumb"><ProofMockup shirt={order.shirt} design={order.listingDesign} /></div>
          <div className="bd-order__text">
            <div className="bd-order__title">{order.listingTitle}</div>
            <div className="bd-muted"><span className="bd-order__price">{order.price}</span> · {order.variant.replace(" · ", ", ")} · Qty 1</div>
            <div className="bd-muted">Personalization: {order.personalization}</div>
          </div>
        </div>
      </div>
      <div className="bd-accordion">Order history <CaretDownIcon size={14} /></div>
      <div className="bd-accordion">Private note <CaretDownIcon size={14} /></div>
    </aside>
  );
}

export type Slots = {
  /** The tool in Etsy's reply-box toolbar. */
  tool: ReactNode;
  /** Floats over the thread, anchored to the tool. */
  anchored?: ReactNode;
  /** Floats just above the reply box, whatever its height. */
  over?: ReactNode;
  /** Sits inside the reply box, above the text. */
  tray?: ReactNode;
  /** Covers Etsy's right sidebar, full height. */
  sheet?: ReactNode;
  /** The toolbar popup, under the extension's icon. */
  popup?: ReactNode;
  /** Where the toolbar icon and the scrim behind the popup go in play mode. */
  popupGoto: string;
  closeGoto: string;
  /** Where Etsy's Send lands in play mode. */
  sendGoto?: string;
  /** Inbox row → frame id. */
  inboxGoto: (s: State) => string;
};

export function Screen({ state, slots }: { state: State; slots: Slots }) {
  const order = convoFor(state);
  const filled = state === "inserted" ? proofText : null;
  return (
    <OrderProvider value={order}>
      <Chrome popupGoto={slots.popupGoto} popupOpen={!!slots.popup}>
        <div className="bd">
          <header className="bd-header">
            <div className="bd-header__title">Messages</div>
            <div className="bd-search"><MagnifyingGlassIcon size={16} />Search your messages</div>
            <div className="bd-header__icons">
              <BellIcon size={20} />
              <span className="bd-avatar" aria-hidden="true">N</span>
            </div>
          </header>
          <div className="bd-body">
            <nav className="bd-folders">
              {["Inbox", "Unread", "Starred", "Sent", "Archived", "Spam", "Trash"].map((f) => (
                <div key={f} className={f === "Inbox" ? "bd-folder bd-folder--active" : "bd-folder"}>
                  {f} {f === "Inbox" ? <span>4</span> : f === "Unread" ? <span>2</span> : null}
                </div>
              ))}
              <div className="bd-folders__rule" />
              {INBOX.map((c) => (
                <div
                  key={c.name}
                  className={c.name === order.buyer ? "bd-convo bd-convo--active cx-convo" : "bd-convo cx-convo"}
                  data-goto={c.state ? slots.inboxGoto(c.state) : undefined}
                >
                  <div className="bd-convo__top">
                    <span className="bd-convo__name">{c.name}</span>
                    <span className="bd-muted">{c.time}</span>
                  </div>
                  <div className="bd-convo__excerpt">{c.excerpt}</div>
                </div>
              ))}
            </nav>
            <main className="bd-main">
              <div className="bd-main__head">
                <div>
                  <div className="bd-main__name">{order.buyer}</div>
                  <div className="bd-muted">Order #{order.receipt}</div>
                </div>
                <div className="bd-main__tools">
                  <span className="bd-tool"><ArchiveIcon size={18} /></span>
                  <span className="bd-tool"><EnvelopeSimpleIcon size={18} /></span>
                  <span className="bd-tool"><TrashIcon size={18} /></span>
                </div>
              </div>
              <Thread groups={threadFor(state)} />
              <div className={filled ? "bd-compose bd-compose--filled cx-compose" : "bd-compose cx-compose"}>
                {slots.over && <div className="cx-over">{slots.over}</div>}
                {slots.tray}
                {filled && <Chips />}
                <div className={filled ? "bd-input bd-input--filled cx-input" : "bd-input"}>{filled ?? "Type your reply"}</div>
                <div className="bd-compose__bar">
                  <span className="bd-tool"><ImageIcon size={18} /></span>
                  <span className="bd-tool"><TagIcon size={18} /></span>
                  <span className="bd-tool"><LightningIcon size={18} /></span>
                  <span className="cx-divider" aria-hidden="true" />
                  <span className="cx-tool-slot">
                    {slots.tool}
                    {slots.anchored}
                  </span>
                  <button type="button" className="bd-send" data-goto={slots.sendGoto}>Send</button>
                </div>
              </div>
            </main>
            <Sidebar />
            {slots.sheet}
          </div>
          {slots.popup && (
            <>
              <div className="bd-scrim cx-scrim" data-goto={slots.closeGoto} title="Close the popup" />
              <div className="cx-popup-slot">{slots.popup}</div>
            </>
          )}
        </div>
      </Chrome>
    </OrderProvider>
  );
}

function Chips() {
  const order = useOrder();
  const names = [`proof-${order.receipt}.png`, `mockup-ivory.jpg`];
  return (
    <ul className="bd-chips">
      {names.map((n, i) => (
        <li key={n} className="bd-chip">
          <span className="bd-chip__thumb"><ProofImage kind={i === 0 ? "design" : "mockup"} /></span>
          <span className="bd-chip__name">{n}</span>
          <button type="button" className="bd-chip__x" aria-label={`Remove ${n}`}><XIcon size={12} weight="bold" /></button>
        </li>
      ))}
    </ul>
  );
}

export { priceText, proofText };
