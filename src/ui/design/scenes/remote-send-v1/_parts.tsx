// Shared pieces of the three directions: the phone screen, the Etsy conversation, the draft
// and its send status, the computer's status, the ship-by date change and the tab bar.
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ChatCircleTextIcon } from "@phosphor-icons/react/dist/csr/ChatCircleText";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { ChecksIcon } from "@phosphor-icons/react/dist/csr/Checks";
import { CircleNotchIcon } from "@phosphor-icons/react/dist/csr/CircleNotch";
import { ClockIcon } from "@phosphor-icons/react/dist/csr/Clock";
import { DesktopIcon } from "@phosphor-icons/react/dist/csr/Desktop";
import { DotsThreeIcon } from "@phosphor-icons/react/dist/csr/DotsThree";
import { ListBulletsIcon } from "@phosphor-icons/react/dist/csr/ListBullets";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { ReceiptIcon } from "@phosphor-icons/react/dist/csr/Receipt";
import { SquaresFourIcon } from "@phosphor-icons/react/dist/csr/SquaresFour";
import { TrayIcon } from "@phosphor-icons/react/dist/csr/Tray";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { COMPUTER, SHIP_BY, type ChatLine, type Draft } from "./_fixtures";
import "./_rs.css";

export type SendState = "draft" | "queued" | "sending" | "sent" | "waiting" | "failed";

/** The scrolling body; a conversation opens at its newest message, as a chat app does. */
export function Scroll({
  end = false,
  tabs = false,
  children,
}: {
  end?: boolean;
  tabs?: boolean;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (end && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [end]);
  return (
    <div ref={box} className={tabs ? "rs-scroll rs-scroll--tabs" : "rs-scroll"}>
      {children}
    </div>
  );
}

export function Screen({ children }: { children: ReactNode }) {
  return <div className="rs">{children}</div>;
}

/** The top bar: Back (or close) on the left, a title with a line under it, an action right. */
export function Bar({
  title,
  sub,
  back,
  right,
  icon = <ArrowLeftIcon />,
}: {
  title: string;
  sub?: ReactNode;
  back?: string;
  right?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <header className="rs-bar">
      <button type="button" className="rs-round" aria-label="Back" data-goto={back}>
        {icon}
      </button>
      <div className="rs-bar__title">
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {right ?? (
        <button type="button" className="rs-round" aria-label="More">
          <DotsThreeIcon weight="bold" />
        </button>
      )}
    </header>
  );
}

function EtsyMark() {
  return (
    <span className="rs-etsy-mark" aria-hidden="true">
      E
    </span>
  );
}

/** Every message in the buyer's Etsy conversation, oldest first. */
export function Chat({ lines, children }: { lines: ChatLine[]; children?: ReactNode }) {
  return (
    <div className="rs-chat">
      {lines.map((line, i) =>
        line.from === "etsy" ? (
          <p key={i} className="rs-etsy">
            <EtsyMark />
            <span>
              {line.text} · <b>{line.at}</b>
            </span>
          </p>
        ) : (
          <div key={i} className={`rs-msg rs-msg--${line.from}`}>
            {line.kind && <span className="rs-msg__kind">{line.kind}</span>}
            {line.images && (
              <div className="rs-imgs">
                {line.images.map((src) => (
                  <img key={src} src={src} alt="" />
                ))}
              </div>
            )}
            <div className="rs-bubble">{line.text}</div>
            <span className="rs-msg__at">{line.at}</span>
          </div>
        ),
      )}
      {children}
    </div>
  );
}

const STATUS: Record<Exclude<SendState, "draft">, { icon: ReactNode; words: string }> = {
  queued: { icon: <ClockIcon weight="bold" />, words: `Approved · waiting for ${COMPUTER}` },
  sending: { icon: <CircleNotchIcon weight="bold" className="rs-spin" />, words: `${COMPUTER} is sending it now` },
  sent: { icon: <ChecksIcon weight="bold" />, words: "Sent on Etsy · 3:07 pm" },
  waiting: { icon: <ClockIcon weight="bold" />, words: `Waiting · ${COMPUTER} is offline` },
  failed: { icon: <WarningCircleIcon weight="bold" />, words: "Not sent · Etsy showed an error" },
};

/** The drafted message, at the end of the conversation: dashed while it waits for approval,
 * then carrying where its send has got to. */
export function DraftBubble({
  draft,
  state,
  onEdit,
  status,
}: {
  draft: Draft;
  state: SendState;
  onEdit?: boolean;
  status?: string;
}) {
  const s = state === "draft" ? null : STATUS[state];
  return (
    <div className={`rs-msg rs-msg--seller rs-draft rs-draft--${state}`}>
      <span className="rs-msg__kind">
        {state === "draft" ? `Draft · ${draft.kind}` : draft.kind}
      </span>
      {draft.images && (
        <div className="rs-imgs">
          {draft.images.map((src) => (
            <img key={src} src={src} alt="" />
          ))}
        </div>
      )}
      <div className="rs-bubble">{draft.text}</div>
      {state === "draft" && onEdit && (
        <button type="button" className="btn btn-ghost btn-sm" style={{ marginTop: 4 }}>
          <PencilSimpleIcon /> Edit message
        </button>
      )}
      {s && (
        <span className={`rs-status rs-status--${state}`}>
          {s.icon}
          {status ?? s.words}
        </span>
      )}
    </div>
  );
}

/** Whether the computer that sends is there: the extension checks in every minute. */
export function ComputerLine({ online = true, compact = false }: { online?: boolean; compact?: boolean }) {
  const words = online
    ? `${COMPUTER} is online · checked in 1 min ago`
    : `${COMPUTER} is offline · last seen 6:12 pm`;
  if (compact)
    return (
      <span className="rs-pill-pc">
        <span className={online ? "rs-dot" : "rs-dot rs-dot--off"} />
        {online ? `${COMPUTER} online` : `${COMPUTER} offline`}
      </span>
    );
  return (
    <p className="rs-pc" style={{ margin: 0 }}>
      <DesktopIcon />
      <span className={online ? "rs-dot" : "rs-dot rs-dot--off"} />
      <span>{words}</span>
    </p>
  );
}

/** Moving Etsy's ship-by date, which Etsy allows once and which messages the buyer. */
export function ShipByChange({ title = "Move Etsy's ship-by date" }: { title?: string }) {
  return (
    <div className="rs-card rs-dates">
      <div className="rs-row">
        <strong className="rs-grow">{title}</strong>
        <span className="rs-tag rs-tag--warn">Once per order</span>
      </div>
      <p className="rs-dates__move" style={{ margin: 0 }}>
        <s>{SHIP_BY.from}</s> → <strong>{SHIP_BY.picked}</strong>
      </p>
      <div className="rs-chips" role="radiogroup" aria-label="New ship-by date">
        {SHIP_BY.choices.map((d) => (
          <button
            key={d}
            type="button"
            role="radio"
            aria-checked={d === SHIP_BY.picked}
            className={d === SHIP_BY.picked ? "rs-chip rs-chip--on" : "rs-chip"}
          >
            {d}
          </button>
        ))}
      </div>
      <p className="rs-soft" style={{ margin: 0 }}>
        Printify expects to ship it {SHIP_BY.estimate}. Etsy sends the note below with the new date.
      </p>
    </div>
  );
}

/** The phone's floating tab bar; direction C adds Messages. */
export function Tabs({
  on,
  messages = false,
  outbox,
}: {
  on: "dashboard" | "orders" | "messages" | "outbox";
  messages?: boolean;
  outbox?: number;
}) {
  const tab = (key: string, label: string, icon: ReactNode, goto?: string, badge?: number) => (
    <span
      role="button"
      tabIndex={0}
      className={on === key ? "rs-tab rs-tab--on" : "rs-tab"}
      data-goto={goto}
    >
      {icon}
      {label}
      {badge ? <span className="rs-badge">{badge}</span> : null}
    </span>
  );
  return (
    <nav className="rs-tabs" aria-label="Pages">
      {!messages && outbox === undefined && tab("dashboard", "Dashboard", <SquaresFourIcon />)}
      {tab("orders", "Orders", <ReceiptIcon />)}
      {messages && tab("messages", "Messages", <ChatCircleTextIcon />, "remote-send-v1/entry/c-messages", 3)}
      {outbox !== undefined &&
        tab("outbox", "Outbox", <TrayIcon />, "remote-send-v1/entry/b-outbox", outbox || undefined)}
      {tab("listings", "Listings", <ListBulletsIcon />)}
      {tab("more", "More", <DotsThreeIcon weight="bold" />)}
    </nav>
  );
}

export function Sent({ children }: { children: ReactNode }) {
  return (
    <div className="rs-notice rs-notice--ok">
      <CheckIcon weight="bold" />
      <p>{children}</p>
    </div>
  );
}
