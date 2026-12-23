// Direction A · On the order: the order's Next card opens a review sheet with the whole Etsy
// conversation and the draft at its end. Approving hands it to the computer; the sheet shows
// the send until Etsy has it.
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { DesktopIcon } from "@phosphor-icons/react/dist/csr/Desktop";
import { TruckIcon } from "@phosphor-icons/react/dist/csr/Truck";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { COMPUTER, MEAGAN, SARAH, type Pending } from "./_fixtures";
import { Bar, Chat, Scroll, ComputerLine, DraftBubble, Screen, Sent, ShipByChange, type SendState } from "./_parts";

const S = "remote-send-v1";

function OrderPage({ order, sent = false, shipBy = false }: { order: Pending; sent?: boolean; shipBy?: boolean }) {
  return (
    <>
      <Bar title={`Order ${order.receipt}`} sub={`${order.buyer} · ${order.item}`} />
      <div className="rs-scroll" style={{ display: "flex", flexDirection: "column", gap: "var(--space-3)" }}>
        <div className="rs-row">
          <span className={shipBy ? "rs-tag rs-tag--warn" : sent ? "rs-tag rs-tag--ok" : "rs-tag"}>
            {shipBy ? "Ship-by date at risk" : sent ? "Shipped" : "Send shipped note"}
          </span>
          <span className="rs-soft">{order.variant}</span>
        </div>
        {sent && (
          <Sent>
            Shipped note sent on Etsy at 3:07 pm by {COMPUTER}. The app read it back from Meagan&apos;s
            conversation.
          </Sent>
        )}
        <section className="rs-next" aria-label="Next step">
          <div>
            <span className="rs-eyebrow">Next</span>
            <h2>
              {shipBy ? "Move the ship-by date" : sent ? "Waiting for delivery" : "Send the shipped note"}
            </h2>
            <p className="rs-muted" style={{ marginTop: 4 }}>
              {shipBy
                ? `${order.why}. Move Etsy's date and tell Sarah.`
                : sent
                  ? "UPS expects it Dec 9. The check-in goes out a day after it arrives."
                  : "UPS picked it up 2 hours ago. Check the message and your computer sends it on Etsy."}
            </p>
          </div>
          {sent ? (
            <button type="button" className="btn btn-secondary rs-full">
              <TruckIcon /> Track
            </button>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-primary rs-full"
                data-goto={shipBy ? `${S}/ship-by/a-order` : `${S}/review/a-order`}
              >
                {shipBy ? "Review date and note" : "Review and send"}
              </button>
              <div className="rs-row" style={{ justifyContent: "space-between" }}>
                <button type="button" className="btn btn-ghost btn-sm">
                  <CopyIcon /> Copy & open in Etsy
                </button>
                <button type="button" className="btn btn-ghost btn-sm">
                  {shipBy ? "I changed it on Etsy" : "Mark as sent"}
                </button>
              </div>
            </>
          )}
        </section>
        <div className="rs-card rs-row">
          <img className="rs-thumb" src={order.thumb} alt="" />
          <div className="rs-grow">
            <strong>{order.item}</strong>
            <div className="rs-soft">{order.variant} · Qty 1</div>
          </div>
        </div>
        <h3 style={{ fontSize: "var(--text-lg)", marginTop: "var(--space-3)" }}>Timeline</h3>
        <Chat lines={order.chat.slice(-2)} />
      </div>
    </>
  );
}

function Footer({ state, shipBy }: { state: SendState; shipBy: boolean }) {
  if (state === "draft")
    return (
      <footer className="rs-foot">
        <ComputerLine />
        <button type="button" className="btn btn-primary rs-full" data-goto={`${S}/sending/a-order`}>
          <DesktopIcon /> {shipBy ? "Move date and send from computer" : "Send from computer"}
        </button>
      </footer>
    );
  if (state === "queued" || state === "sending")
    return (
      <footer className="rs-foot">
        <ol className="rs-steps" aria-label="Send progress">
          <li className="done">Approved</li>
          <li className="now">{COMPUTER} picks it up</li>
          <li>Sent and checked on Etsy</li>
        </ol>
        <div className="rs-foot__row">
          <button type="button" className="btn btn-secondary" data-goto={`${S}/review/a-order`}>
            Cancel send
          </button>
          <button type="button" className="btn btn-secondary" data-goto={`${S}/sent/a-order`}>
            Close
          </button>
        </div>
        <p className="rs-soft" style={{ margin: 0, textAlign: "center" }}>
          You can close this. The order moves on when it&apos;s sent.
        </p>
      </footer>
    );
  if (state === "waiting")
    return (
      <footer className="rs-foot">
        <div className="rs-notice rs-notice--warn">
          <DesktopIcon />
          <p>
            {COMPUTER} hasn&apos;t checked in since 6:12 pm. The message sends as soon as Chrome is
            open there, or send it yourself now.
          </p>
        </div>
        <button type="button" className="btn btn-primary rs-full">
          <CopyIcon /> Copy & open in Etsy
        </button>
        <button type="button" className="btn btn-ghost btn-sm" style={{ alignSelf: "center" }} data-goto={`${S}/review/a-order`}>
          Cancel send
        </button>
      </footer>
    );
  return (
    <footer className="rs-foot">
      <div className="rs-notice rs-notice--danger">
        <WarningCircleIcon />
        <p>
          Etsy showed an error when {COMPUTER} pressed Send, and the message isn&apos;t in the
          conversation. Nothing reached Meagan.
        </p>
      </div>
      <div className="rs-foot__row">
        <button type="button" className="btn btn-secondary">
          <CopyIcon /> Copy & open in Etsy
        </button>
        <button type="button" className="btn btn-primary" data-goto={`${S}/sending/a-order`}>
          <ArrowCounterClockwiseIcon /> Try again
        </button>
      </div>
    </footer>
  );
}

function ReviewSheet({ order, state, shipBy }: { order: Pending; state: SendState; shipBy: boolean }) {
  return (
    <div className="rs-sheet" role="dialog" aria-label={`Message to ${order.buyer}`}>
      <span className="rs-grab" />
      <Bar
        title={shipBy ? `Ship-by date and note` : `Message to ${order.buyer}`}
        sub={`Etsy conversation · ${order.chat.length} messages`}
        icon={<XIcon />}
        back={`${S}/entry/a-order`}
        right={<span />}
      />
      <Scroll end={!shipBy}>
        <Chat lines={order.chat}>
          {shipBy && <ShipByChange />}
          <DraftBubble draft={order.draft} state={state} onEdit />
        </Chat>
      </Scroll>
      <Footer state={state} shipBy={shipBy} />
    </div>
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
    <Screen>
      <OrderPage order={order} sent={state === "sent"} shipBy={shipBy} />
      {sheet && (
        <>
          <div className="rs-dim" />
          <ReviewSheet order={order} state={sheet} shipBy={shipBy} />
        </>
      )}
    </Screen>
  );
}
