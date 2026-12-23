// The order's timeline, as the order page draws it, with the message to send at its end. The
// message's border and the quiet line under it say where the send has got to: dashed while it
// waits for you, dotted once approved, plain once Etsy has it.
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { CalendarBlankIcon } from "@phosphor-icons/react/dist/csr/CalendarBlank";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { ClockIcon } from "@phosphor-icons/react/dist/csr/Clock";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { RobotIcon } from "@phosphor-icons/react/dist/csr/Robot";
import { ShoppingBagIcon } from "@phosphor-icons/react/dist/csr/ShoppingBag";
import { StorefrontIcon } from "@phosphor-icons/react/dist/csr/Storefront";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import type { ReactNode } from "react";
import { COMPUTER, type Draft, type Entry, type Order, type Picture } from "./_fixtures";
import "./_tl.css";

export type SendState = "draft" | "approved" | "sent" | "offline" | "failed";

const S = "remote-send-v4";

export function Mockup({ picture, className = "" }: { picture: Picture; className?: string }) {
  if (!picture.on) return <img className={className} src={picture.src} alt={picture.label} />;
  return (
    <div className={`mock ${className}`}>
      <img src={picture.on} alt="" />
      <img className="mock__art" src={picture.src} alt={picture.label} />
    </div>
  );
}

function Pictures({ pictures }: { pictures: Picture[] }) {
  return (
    <div className="tl-pics">
      {pictures.map((p) => (
        <div key={p.label} className={p.design ? "tl-pic tl-pic--design" : "tl-pic"}>
          <Mockup picture={p} className="tl-pic__img" />
        </div>
      ))}
    </div>
  );
}

const ICON: Record<Entry["kind"], ReactNode> = {
  buyer: null,
  seller: <StorefrontIcon weight="bold" />,
  etsy: <ShoppingBagIcon weight="bold" />,
  app: <RobotIcon weight="bold" />,
  warning: <WarningIcon weight="fill" />,
};

function Item({ entry }: { entry: Entry }) {
  return (
    <li className={`tl-item tl-item--${entry.kind}`}>
      <span className={`tl-icon tl-icon--${entry.kind}`}>{entry.kind === "buyer" ? entry.who[0] : ICON[entry.kind]}</span>
      <div style={{ minWidth: 0 }}>
        <div className="tl-meta">
          <b>{entry.who}</b>
          <time>{entry.at}</time>
          {entry.tag && <span className="tl-kind">{entry.tag}</span>}
        </div>
        {entry.title && <p className="tl-title">{entry.title}</p>}
        {entry.pictures && !entry.text && <Pictures pictures={entry.pictures} />}
        {entry.text && (
          <div className="tl-msg">
            {entry.pictures && <Pictures pictures={entry.pictures} />}
            {entry.text}
          </div>
        )}
      </div>
    </li>
  );
}

function Line({ tone, icon, children, links }: { tone?: string; icon: ReactNode; children: ReactNode; links?: ReactNode }) {
  return (
    <div className={tone ? `tl-status tl-status--${tone}` : "tl-status"}>
      <span className="tl-status__icon">{icon}</span>
      <span>{children}</span>
      {links && <span className="sl-links tl-status__links">{links}</span>}
    </div>
  );
}

function Status({ state, buyer }: { state: SendState; buyer: string }) {
  if (state === "approved")
    return (
      <Line icon={<ClockIcon weight="bold" />}>
        Approved 3:05 pm · waiting for {COMPUTER} ·{" "}
        <button type="button" className="sl-link sl-link--quiet" data-goto={`${S}/draft`}>
          Cancel
        </button>
      </Line>
    );
  if (state === "sent")
    return (
      <Line tone="sent" icon={<CheckIcon weight="bold" />}>
        Approved 3:05 pm · Sent 3:07 pm
      </Line>
    );
  if (state === "offline")
    return (
      <Line
        tone="offline"
        icon={<ClockIcon weight="bold" />}
        links={
          <>
            <button type="button" className="sl-link">
              <CopyIcon /> Copy & open in Etsy
            </button>
            <button type="button" className="sl-link sl-link--quiet" data-goto={`${S}/draft`}>
              Cancel
            </button>
          </>
        }
      >
        Approved 3:05 pm · {COMPUTER} offline since 6:12 pm, sends when Chrome opens
      </Line>
    );
  return (
    <Line
      tone="failed"
      icon={<WarningCircleIcon weight="bold" />}
      links={
        <>
          <button type="button" className="sl-link" data-goto={`${S}/approved`}>
            <ArrowCounterClockwiseIcon /> Try again
          </button>
          <button type="button" className="sl-link sl-link--quiet">
            <CopyIcon /> Copy & open in Etsy
          </button>
        </>
      }
    >
      Approved 3:05 pm · Not sent: Etsy showed an error, nothing reached {buyer}
    </Line>
  );
}

/** The message going out, last in the timeline. */
function Outgoing({ draft, state, buyer, sendTo }: { draft: Draft; state: SendState; buyer: string; sendTo: string }) {
  const pending = state === "draft" || state === "approved" || state === "offline";
  return (
    <li className={`tl-item tl-item--seller tl-item--out tl-out--${state}`} id="outgoing">
      <span className={pending ? "tl-icon tl-icon--pending" : "tl-icon tl-icon--seller"}>
        <StorefrontIcon weight="bold" />
      </span>
      <div style={{ minWidth: 0 }}>
        <div className="tl-meta">
          <b>You</b>
          <time>{state === "draft" ? "Draft" : state === "sent" ? "3:07 pm" : "Not sent yet"}</time>
          <span className="tl-kind">{draft.kind}</span>
        </div>
        {draft.also && (
          <p className="tl-also" style={{ marginTop: 6 }}>
            <CalendarBlankIcon /> {state === "sent" ? draft.also.replace("Moves", "Moved").replace(" when it sends", "") : draft.also}
          </p>
        )}
        <div className="tl-msg">
          {draft.pictures && <Pictures pictures={draft.pictures} />}
          {draft.text}
        </div>
        {state === "draft" ? (
          <>
            <div className="tl-actions">
              <button type="button" className="sl-btn sl-btn--sm" data-goto={sendTo}>
                <PaperPlaneTiltIcon weight="fill" /> {draft.also ? "Move date and send" : "Send"}
              </button>
              <button type="button" className="sl-link sl-link--quiet">
                <PencilSimpleIcon /> Edit
              </button>
            </div>
            <Line icon={<span className="tl-dot" />}>
              {COMPUTER} is online and sends it within a minute{draft.pictures ? ", pictures attached" : ""}
            </Line>
          </>
        ) : (
          <Status state={state} buyer={buyer} />
        )}
      </div>
    </li>
  );
}

export function Timeline({
  order,
  state,
  sendTo = `${S}/approved`,
}: {
  order: Order;
  state: SendState;
  sendTo?: string;
}) {
  return (
    <section aria-label="Timeline">
      <div className="tl-head">
        <h2>Timeline</h2>
        <span className="tl-seg" role="tablist">
          <span className="on">All</span>
          <span>Messages</span>
          <span>App</span>
        </span>
      </div>
      <ol className="tl">
        {order.timeline.map((entry, i) => (
          <DayAndItem key={i} entry={entry} />
        ))}
        <Outgoing draft={order.draft} state={state} buyer={order.buyer} sendTo={sendTo} />
      </ol>
    </section>
  );
}

function DayAndItem({ entry }: { entry: Entry }) {
  return (
    <>
      {entry.day && <li className="tl-day">{entry.day}</li>}
      <Item entry={entry} />
    </>
  );
}
