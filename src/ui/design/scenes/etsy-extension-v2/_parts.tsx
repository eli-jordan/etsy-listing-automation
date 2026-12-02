// Shared pieces for the extension frames: a neutral stand-in for the Etsy conversation page
// (browser chrome, thread, reply box, order sidebar) and the assist panel shell in app styles.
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
import { MinusIcon } from "@phosphor-icons/react/dist/csr/Minus";
import { PuzzlePieceIcon } from "@phosphor-icons/react/dist/csr/PuzzlePiece";
import { StarIcon } from "@phosphor-icons/react/dist/csr/Star";
import { TagIcon } from "@phosphor-icons/react/dist/csr/Tag";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { createContext, useContext, type ReactNode } from "react";
import "../custom-orders-v8/_orders.css";
import { ProofMockup } from "../custom-orders-v8/_parts";
import { attachmentsFor, earlier, inboxFor, order as hannah, type Convo, type DayGroup } from "./_fixtures";
import "./_ext.css";

export const SCENE = "etsy-extension-v2";
export const go = (frame: string) => `${SCENE}/${frame}`;

/** Inbox rows that open a frame in play mode. */
const CONVO_FRAME: Record<string, string | undefined> = {
  "Hannah R.": "etsy-extension-v2/proof-ready",
  "Marco T.": "etsy-extension-v2/reply-captured",
};

/** Whose conversation the frame shows: Hannah by default, Marco on the reply-captured frame. */
const OrderCtx = createContext<Convo>(hannah);
export const OrderProvider = OrderCtx.Provider;
export const useOrder = () => useContext(OrderCtx);

/** The app's t-shirt mark, as on the sidebar brand. */
export function AppMark({ size = 26 }: { size?: number }) {
  return (
    <span className="sa-mark" style={{ width: size, height: size }} aria-hidden="true">
      <svg
        width={size * 0.58}
        height={size * 0.58}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M8 3 L6 6 L4 8 L5 11 L8 10 L8 20 L16 20 L16 10 L19 11 L20 8 L18 6 L16 3 Q14 5 12 5 Q10 5 8 3 Z" />
      </svg>
    </span>
  );
}

/** A proof image: the design file or the mockup on the ordered shirt. */
export function ProofImage({ kind }: { kind: "design" | "mockup" }) {
  const order = useOrder();
  if (kind === "mockup") return <ProofMockup shirt={order.shirt} design={order.design} />;
  return (
    <div className="sa-design">
      <img src={order.design} alt="" />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Browser chrome

export function BrowserChrome({ extActive = false, children }: { extActive?: boolean; children: ReactNode }) {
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
        <span className="ch-icon">
          <ArrowLeftIcon size={16} />
        </span>
        <span className="ch-icon ch-icon--off">
          <ArrowRightIcon size={16} />
        </span>
        <span className="ch-icon">
          <ArrowClockwiseIcon size={16} />
        </span>
        <div className="ch-omni">
          <LockSimpleIcon size={13} weight="bold" />
          <span>
            etsy.com<span className="ch-omni__path">/messages/{order.conversationId}</span>
          </span>
          <StarIcon size={14} className="ch-omni__star" />
        </div>
        <button
          type="button"
          className={extActive ? "ch-ext ch-ext--active" : "ch-ext"}
          data-goto={go("popup")}
          aria-label="Studio assist"
          title="Studio assist"
        >
          <AppMark size={20} />
          <span className="ch-ext__badge">2</span>
        </button>
        <span className="ch-icon">
          <PuzzlePieceIcon size={16} />
        </span>
        <span className="ch-avatar" aria-hidden="true">
          E
        </span>
      </div>
      <div className="ch-viewport">{children}</div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Stand-in Etsy conversation page (neutral greys, no marketplace branding)

function Thread({ groups }: { groups: DayGroup[] }) {
  const order = useOrder();
  return (
    <div className="bd-thread">
      {groups.map((g) => (
        <div key={g.date} className="bd-day">
          <div className="bd-date">{g.date}</div>
          {g.messages.map((m, i) => (
            <div key={i} className={`bd-msg bd-msg--${m.from}`}>
              {m.from === "buyer" && (
                <span className="bd-avatar" aria-hidden="true">
                  {order.buyerInitial}
                </span>
              )}
              <div className="bd-msg__col">
                {m.images && (
                  <div className="bd-msg__images">
                    {m.images.map((k) => (
                      <div key={k} className="bd-msg__image">
                        <ProofImage kind={k as "design" | "mockup"} />
                      </div>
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

/** `sendTo`: where pressing Send lands in play mode. */
export function Compose({ text, chips = false, sendTo }: { text?: string; chips?: boolean; sendTo?: string }) {
  const order = useOrder();
  return (
    <div className={text ? "bd-compose bd-compose--filled" : "bd-compose"}>
      {chips && (
        <ul className="bd-chips">
          {attachmentsFor(order).map((a) => (
            <li key={a.name} className="bd-chip">
              <span className="bd-chip__thumb">
                <ProofImage kind={a.kind} />
              </span>
              <span className="bd-chip__name">{a.name}</span>
              <button type="button" className="bd-chip__x" aria-label={`Remove ${a.name}`}>
                <XIcon size={12} weight="bold" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className={text ? "bd-input bd-input--filled" : "bd-input"}>{text ?? "Type your reply"}</div>
      <div className="bd-compose__bar">
        <span className="bd-tool" title="Upload image">
          <ImageIcon size={18} />
        </span>
        <span className="bd-tool" title="Quick discount">
          <TagIcon size={18} />
        </span>
        <span className="bd-tool" title="Quick replies">
          <LightningIcon size={18} />
        </span>
        <button type="button" className="bd-send" data-goto={sendTo}>
          Send
        </button>
      </div>
    </div>
  );
}

function Sidebar() {
  const order = useOrder();
  return (
    <aside className="bd-side">
      <div className="bd-buyer">
        <span className="bd-avatar bd-avatar--lg" aria-hidden="true">
          {order.buyerInitial}
        </span>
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
          <div className="bd-order__thumb">
            <ProofMockup shirt={order.shirt} design={order.listingDesign} />
          </div>
          <div className="bd-order__text">
            <div className="bd-order__title">{order.listingTitle}</div>
            <div className="bd-muted">
              <span className="bd-order__price">{order.price}</span> · {order.variant.replace(" · ", ", ")} · Qty 1
            </div>
            <div className="bd-muted">Personalization: {order.personalization}</div>
          </div>
        </div>
      </div>
      <div className="bd-accordion">
        Order history <CaretDownIcon size={14} />
      </div>
      <div className="bd-accordion">
        Private note <CaretDownIcon size={14} />
      </div>
    </aside>
  );
}

export function EtsyPage({
  groups = [earlier],
  compose = <Compose />,
  dim = false,
  children,
}: {
  groups?: DayGroup[];
  compose?: ReactNode;
  dim?: boolean;
  children?: ReactNode;
}) {
  const order = useOrder();
  return (
    <div className="bd">
      <header className="bd-header">
        <div className="bd-header__title">Messages</div>
        <div className="bd-search">
          <MagnifyingGlassIcon size={16} />
          Search your messages
        </div>
        <div className="bd-header__icons">
          <BellIcon size={20} />
          <span className="bd-avatar" aria-hidden="true">
            N
          </span>
        </div>
      </header>
      <div className="bd-body">
        <nav className="bd-folders">
          <div className="bd-folder bd-folder--active">
            Inbox <span>3</span>
          </div>
          <div className="bd-folder">
            Unread <span>1</span>
          </div>
          <div className="bd-folder">Starred</div>
          <div className="bd-folder">Sent</div>
          <div className="bd-folder">Archived</div>
          <div className="bd-folder">Spam</div>
          <div className="bd-folder">Trash</div>
          <div className="bd-folders__rule" />
          {inboxFor(order).map((c) => (
            <div
              key={c.name}
              className={c.active ? "bd-convo bd-convo--active" : "bd-convo"}
              data-goto={CONVO_FRAME[c.name]}
              style={CONVO_FRAME[c.name] ? { cursor: "pointer" } : undefined}
            >
              <div className="bd-convo__top">
                <span className={c.unread ? "bd-convo__name bd-convo__name--unread" : "bd-convo__name"}>{c.name}</span>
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
              <span className="bd-tool" title="Archive">
                <ArchiveIcon size={18} />
              </span>
              <span className="bd-tool" title="Mark unread">
                <EnvelopeSimpleIcon size={18} />
              </span>
              <span className="bd-tool" title="Delete">
                <TrashIcon size={18} />
              </span>
            </div>
          </div>
          <Thread groups={groups} />
          {compose}
        </main>
        <Sidebar />
      </div>
      {dim && <div className="bd-scrim" data-goto={go("proof-ready")} title="Close the popup" />}
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The assist panel (ours: app tokens and type)

export function AssistPanel({ children, foot }: { children: ReactNode; foot?: ReactNode }) {
  return (
    <section className="sa-panel" aria-label="Studio assist">
      <header className="sa-head">
        <AppMark />
        <div className="sa-head__title">Studio assist</div>
        <span className="sa-conn">
          <span className="sa-dot" aria-hidden="true" />
          Connected
        </span>
        <button type="button" className="sa-iconbtn" aria-label="Minimise panel" title="Minimise">
          <MinusIcon size={16} weight="bold" />
        </button>
      </header>
      <div className="sa-body">{children}</div>
      {foot && <footer className="sa-foot">{foot}</footer>}
    </section>
  );
}

export function OrderLine({ state, tone }: { state: string; tone: "accent" | "ok" | "busy" }) {
  const order = useOrder();
  return (
    <div className="sa-order">
      <div className="sa-order__num">Order #{order.receipt}</div>
      <div className={`sa-state sa-state--${tone}`}>
        <span className="sa-state__dot" aria-hidden="true" />
        {state}
      </div>
    </div>
  );
}
