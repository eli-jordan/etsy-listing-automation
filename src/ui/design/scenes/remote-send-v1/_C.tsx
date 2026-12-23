// Direction C · Messages: the app mirrors the Etsy conversations the extension has read, as a
// messaging app. A due message waits in the composer, filled; Send is the approval, and the
// message's ticks follow it to the computer and onto Etsy. The seller can also write their own.
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { ArrowUpIcon } from "@phosphor-icons/react/dist/csr/ArrowUp";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { DesktopIcon } from "@phosphor-icons/react/dist/csr/Desktop";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { COMPUTER, INBOX, MEAGAN, SARAH, SHIP_BY, type Pending } from "./_fixtures";
import { Bar, Chat, ComputerLine, DraftBubble, Scroll, Screen, Tabs, type SendState } from "./_parts";

const S = "remote-send-v1";

function Inbox() {
  return (
    <Screen>
      <div className="rs-big-title rs-row" style={{ alignItems: "flex-end" }}>
        <h1 className="rs-grow">Messages</h1>
        <button type="button" className="rs-round" aria-label="Search messages">
          <MagnifyingGlassIcon />
        </button>
      </div>
      <Scroll tabs>
        <div style={{ marginBottom: "var(--space-3)" }}>
          <ComputerLine />
        </div>
        <div className="rs-list">
          {INBOX.map((c) => (
            <button
              key={c.buyer}
              type="button"
              className="rs-item"
              data-goto={
                c.buyer === "Meagan" ? `${S}/review/c-messages` : c.buyer === "Sarah" ? `${S}/ship-by/c-messages` : undefined
              }
            >
              <img className="rs-thumb rs-thumb--round" src={c.thumb} alt="" />
              <div className="rs-grow">
                <div className="rs-row">
                  <span className="rs-item__name rs-grow" style={{ fontWeight: c.unread ? 700 : 600 }}>
                    {c.buyer}
                  </span>
                  <span className="rs-soft">{c.at}</span>
                  {c.unread && <span className="rs-dot" style={{ background: "var(--color-accent)", boxShadow: "none" }} />}
                </div>
                <div className="rs-soft">{c.item}</div>
                <div className="rs-item__line" style={{ WebkitLineClamp: 1, color: c.unread ? "var(--color-text)" : undefined }}>
                  {c.last}
                </div>
                {c.chip && (
                  <span className={c.tone === "warn" ? "rs-tag rs-tag--warn" : "rs-tag"} style={{ marginTop: 6 }}>
                    {c.chip}
                  </span>
                )}
              </div>
            </button>
          ))}
        </div>
      </Scroll>
      <Tabs on="messages" messages />
    </Screen>
  );
}

const TEMPLATES = ["Shipped note", "Check-in", "Ship-by date", "Write my own"];

function Composer({ p, filled, shipBy }: { p: Pending; filled: boolean; shipBy: boolean }) {
  const picked = shipBy ? "Ship-by date" : filled ? "Shipped note" : null;
  return (
    <footer className="rs-composer">
      <div className="rs-chips rs-chips--scroll" aria-label="Start from">
        {TEMPLATES.map((t) => (
          <button key={t} type="button" className={t === picked ? "rs-chip rs-chip--on" : "rs-chip"}>
            {t}
          </button>
        ))}
      </div>
      {shipBy && (
        <div className="rs-card" style={{ padding: "var(--space-2) var(--space-3)" }}>
          <div className="rs-row" style={{ fontSize: "var(--text-md)" }}>
            <span className="rs-grow">
              Ship-by <s className="rs-muted">{SHIP_BY.from}</s> → <strong>{SHIP_BY.picked}</strong>
            </span>
            <button type="button" className="btn btn-ghost btn-sm">
              Change
            </button>
          </div>
          <p className="rs-soft" style={{ margin: 0 }}>
            Etsy moves the date once per order and sends this note with it.
          </p>
        </div>
      )}
      <div className="rs-field">
        <div className={filled ? "rs-field__box" : "rs-field__box rs-field__box--empty"} role="textbox" aria-multiline="true">
          {filled ? p.draft.text : `Message ${p.buyer}`}
        </div>
        <button
          type="button"
          className="btn btn-primary rs-send"
          aria-label={shipBy ? "Move date and send" : "Send"}
          disabled={!filled}
          data-goto={filled ? `${S}/sending/c-messages` : undefined}
        >
          <ArrowUpIcon weight="bold" />
        </button>
      </div>
      <p className="rs-pc" style={{ margin: 0, fontSize: "var(--text-xs)" }}>
        <DesktopIcon /> Sends from {COMPUTER} in about a minute
      </p>
    </footer>
  );
}

function Conversation({ p, state, shipBy = false }: { p: Pending; state: SendState; shipBy?: boolean }) {
  const inThread = state !== "draft";
  return (
    <Screen>
      <Bar title={p.buyer} sub={`Order ${p.receipt} · ${p.item}`} back={`${S}/entry/c-messages`} />
      {state === "waiting" && (
        <div className="rs-notice rs-notice--warn" style={{ borderRadius: 0 }}>
          <DesktopIcon />
          <p>{COMPUTER} has been offline since 6:12 pm. Your message sends when Chrome is open there.</p>
        </div>
      )}
      <Scroll end>
        <Chat lines={p.chat}>
          {inThread && (
            <DraftBubble
              draft={p.draft}
              state={state}
              status={state === "failed" ? "Not sent · Etsy showed an error" : undefined}
            />
          )}
          {state === "waiting" && (
            <div className="rs-row" style={{ alignSelf: "flex-end" }}>
              <button type="button" className="btn btn-ghost btn-sm" data-goto={`${S}/review/c-messages`}>
                Cancel
              </button>
              <button type="button" className="btn btn-secondary btn-sm">
                <CopyIcon /> Copy & open in Etsy
              </button>
            </div>
          )}
          {state === "failed" && (
            <div className="rs-notice rs-notice--danger" style={{ alignSelf: "stretch" }}>
              <WarningCircleIcon />
              <div>
                <p>Nothing reached Meagan: the message isn&apos;t in the Etsy conversation.</p>
                <div className="rs-row" style={{ marginTop: 8 }}>
                  <button type="button" className="btn btn-primary btn-sm" data-goto={`${S}/sending/c-messages`}>
                    <ArrowCounterClockwiseIcon /> Try again
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm">
                    <CopyIcon /> Copy & open in Etsy
                  </button>
                </div>
              </div>
            </div>
          )}
        </Chat>
      </Scroll>
      {state === "queued" && (
        <div className="rs-toast" role="status">
          <span className="rs-grow">Sending from {COMPUTER}…</span>
          <button type="button" className="btn btn-sm" data-goto={`${S}/review/c-messages`}>
            Undo
          </button>
          <button type="button" className="btn btn-sm" data-goto={`${S}/sent/c-messages`}>
            OK
          </button>
        </div>
      )}
      <Composer p={p} filled={!inThread} shipBy={shipBy} />
    </Screen>
  );
}

export type CState = "entry" | "review" | "sending" | "sent" | "waiting" | "failed" | "ship-by";

const THREAD: Record<Exclude<CState, "entry" | "ship-by">, SendState> = {
  review: "draft",
  sending: "queued",
  sent: "sent",
  waiting: "waiting",
  failed: "failed",
};

export function DirectionC({ state }: { state: CState }) {
  if (state === "entry") return <Inbox />;
  if (state === "ship-by") return <Conversation p={SARAH} state="draft" shipBy />;
  return <Conversation p={MEAGAN} state={THREAD[state]} />;
}
