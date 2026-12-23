// Send from your phone, direction A (picked 2026-12-21) in the phone's glass style: the order's
// Next card opens a frosted review sheet with the whole Etsy conversation and the draft at its
// end; a floating glass bar carries the computer's status and the one action.
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { CircleNotchIcon } from "@phosphor-icons/react/dist/csr/CircleNotch";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { DesktopIcon } from "@phosphor-icons/react/dist/csr/Desktop";
import { DotsThreeIcon } from "@phosphor-icons/react/dist/csr/DotsThree";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { TruckIcon } from "@phosphor-icons/react/dist/csr/Truck";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { COMPUTER, MEAGAN, SARAH, SHIP_BY, type ChatLine, type Pending } from "./_fixtures";
import { Chat, DraftBubble, Scroll, ShipByChange, type SendState } from "./_parts";
import "./_glass.css";

const S = "remote-send-v2";

function Pins() {
  return (
    <>
      <button type="button" className="gl-pin gl-pin--left" aria-label="Back">
        <ArrowLeftIcon />
      </button>
      <button type="button" className="gl-pin gl-pin--right" aria-label="More">
        <DotsThreeIcon weight="bold" />
      </button>
    </>
  );
}

function NextPanel({ sent, shipBy }: { sent: boolean; shipBy: boolean }) {
  if (sent)
    return (
      <section className="gl-panel" aria-label="Next step">
        <div>
          <span className="gl-kicker">Next</span>
          <h2>Waiting for delivery</h2>
          <p className="rs-muted" style={{ marginTop: 4 }}>
            UPS expects it Dec 9. The check-in goes out a day after it arrives.
          </p>
        </div>
        <button type="button" className="btn btn-secondary gl-btn">
          <TruckIcon /> Track
        </button>
      </section>
    );
  return (
    <section className="gl-panel" aria-label="Next step">
      <div>
        <span className="gl-kicker">Next</span>
        <h2>{shipBy ? "Move the ship-by date" : "Send the shipped note"}</h2>
        <p className="rs-muted" style={{ marginTop: 4 }}>
          {shipBy
            ? `Printify expects to ship it ${SHIP_BY.estimate}, after Etsy's ${SHIP_BY.from}. Move the date and tell Sarah.`
            : "UPS picked it up 2 hours ago. Check the message and your computer sends it on Etsy."}
        </p>
      </div>
      <button type="button" className="btn btn-primary gl-btn" data-goto={shipBy ? `${S}/ship-by` : `${S}/review`}>
        <PaperPlaneTiltIcon /> {shipBy ? "Review date and note" : "Review and send"}
      </button>
      <div className="gl-links">
        <button type="button" className="btn btn-ghost btn-sm">
          <CopyIcon /> Copy & open in Etsy
        </button>
        <button type="button" className="btn btn-ghost btn-sm">
          {shipBy ? "I changed it on Etsy" : "Mark as sent"}
        </button>
      </div>
    </section>
  );
}

function OrderPage({ order, sent = false, shipBy = false }: { order: Pending; sent?: boolean; shipBy?: boolean }) {
  const sentNote: ChatLine = {
    from: "seller",
    at: "Today, 3:07 pm · sent from your phone",
    kind: "Shipped note",
    text: `${order.draft.text.split("\n\n").slice(0, 2).join("\n\n")} …`,
  };
  const timeline = sent ? [...order.chat.slice(-2), sentNote] : order.chat.slice(-2);
  return (
    <div className="gl-page">
      <div className="gl-hero">
        <img src={order.thumb} alt="" />
      </div>
      <div className="gl-sheet">
        <div>
          <div className="rs-row" style={{ marginBottom: 6 }}>
            <span className={shipBy ? "rs-tag rs-tag--warn" : sent ? "rs-tag rs-tag--ok" : "rs-tag"}>
              {shipBy ? "Ship-by date at risk" : sent ? "Shipped" : "Send shipped note"}
            </span>
            <span className="gl-kicker">Order {order.receipt}</span>
          </div>
          <h1>{order.item}</h1>
          <p className="rs-muted" style={{ margin: "4px 0 0" }}>
            {order.buyer} · {order.variant}
          </p>
        </div>
        <NextPanel sent={sent} shipBy={shipBy} />
        <section className="gl-panel">
          <span className="gl-kicker">Timeline</span>
          <Chat lines={timeline} />
        </section>
      </div>
    </div>
  );
}

function ActionBar({ state, shipBy }: { state: SendState; shipBy: boolean }) {
  if (state === "draft")
    return (
      <footer className="gl-bar">
        <div className="gl-bar__status">
          <DesktopIcon />
          <span className="rs-dot" />
          <span className="gl-bar__text">{COMPUTER} is online · checked in 1 min ago</span>
        </div>
        <button type="button" className="btn btn-primary gl-btn" data-goto={`${S}/sending`}>
          <PaperPlaneTiltIcon /> {shipBy ? "Move date and send" : "Send from computer"}
        </button>
      </footer>
    );
  if (state === "queued")
    return (
      <footer className="gl-bar">
        <div className="gl-bar__status">
          <CircleNotchIcon weight="bold" className="rs-spin" style={{ color: "var(--color-accent)" }} />
          <span className="gl-bar__text">
            <strong>Waiting for {COMPUTER}</strong>
            Usually under a minute. You can close this; the order moves on once Etsy has it.
          </span>
        </div>
        <div className="gl-bar__row">
          <button type="button" className="btn btn-secondary gl-btn" data-goto={`${S}/review`}>
            Cancel send
          </button>
          <button type="button" className="btn btn-secondary gl-btn" data-goto={`${S}/sent`}>
            Close
          </button>
        </div>
      </footer>
    );
  if (state === "waiting")
    return (
      <footer className="gl-bar gl-bar--warn">
        <div className="gl-bar__status">
          <DesktopIcon />
          <span className="gl-bar__text">
            <strong>{COMPUTER} is offline</strong>
            Last seen 6:12 pm. It sends as soon as Chrome is open there, or send it yourself now.
          </span>
        </div>
        <button type="button" className="btn btn-primary gl-btn">
          <CopyIcon /> Copy & open in Etsy
        </button>
        <button type="button" className="btn btn-ghost btn-sm" style={{ alignSelf: "center" }} data-goto={`${S}/review`}>
          Cancel send
        </button>
      </footer>
    );
  return (
    <footer className="gl-bar gl-bar--danger">
      <div className="gl-bar__status">
        <WarningCircleIcon weight="fill" />
        <span className="gl-bar__text">
          <strong>Not sent</strong>
          Etsy showed an error and the message isn&apos;t in the conversation. Nothing reached Meagan.
        </span>
      </div>
      <div className="gl-bar__row">
        <button type="button" className="btn btn-secondary gl-btn">
          <CopyIcon /> Copy & open
        </button>
        <button type="button" className="btn btn-primary gl-btn" data-goto={`${S}/sending`}>
          <ArrowCounterClockwiseIcon /> Try again
        </button>
      </div>
    </footer>
  );
}

function ReviewSheet({ order, state, shipBy }: { order: Pending; state: SendState; shipBy: boolean }) {
  return (
    <>
      <div className="gl-dim" />
      <div className="gl-review" role="dialog" aria-label={`Message to ${order.buyer}`}>
        <span className="rs-grab" />
        <header className="gl-review__head">
          <div className="rs-grow">
            <h2>{shipBy ? "Ship-by date and note" : `Message to ${order.buyer}`}</h2>
            <p>Etsy conversation · {order.chat.length} messages</p>
          </div>
          <button type="button" className="gl-pin gl-close" aria-label="Close" data-goto={`${S}/entry`}>
            <XIcon />
          </button>
        </header>
        <Scroll end={!shipBy}>
          <Chat lines={order.chat}>
            {shipBy && <ShipByChange />}
            <DraftBubble draft={order.draft} state={state} onEdit={state === "draft"} />
          </Chat>
        </Scroll>
        <ActionBar state={state} shipBy={shipBy} />
      </div>
    </>
  );
}

export type AState = "entry" | "review" | "sending" | "sent" | "waiting" | "failed" | "ship-by";

const SHEET: Partial<Record<AState, SendState>> = {
  review: "draft",
  sending: "queued",
  waiting: "waiting",
  failed: "failed",
  "ship-by": "draft",
};

export function DirectionA({ state }: { state: AState }) {
  const shipBy = state === "ship-by";
  const order = shipBy ? SARAH : MEAGAN;
  const sheet = SHEET[state];
  return (
    <div className="rs gl">
      <Pins />
      <OrderPage order={order} sent={state === "sent"} shipBy={shipBy} />
      {sheet && <ReviewSheet order={order} state={sheet} shipBy={shipBy} />}
      {state === "sent" && (
        <div className="gl-toast" role="status">
          <CheckCircleIcon weight="fill" />
          <span className="rs-grow">
            Sent on Etsy at 3:07 pm by {COMPUTER}, and read back from Meagan&apos;s conversation.
          </span>
        </div>
      )}
    </div>
  );
}
