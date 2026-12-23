// Direction B · Outbox: every message waiting for the seller in one place, a tab of its own.
// Review goes through them one at a time (conversation, then the draft, then Approve or Skip),
// and the approved ones wait under "On its way" until the computer has sent each.
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { CalendarBlankIcon } from "@phosphor-icons/react/dist/csr/CalendarBlank";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { ChecksIcon } from "@phosphor-icons/react/dist/csr/Checks";
import { CircleNotchIcon } from "@phosphor-icons/react/dist/csr/CircleNotch";
import { ClockIcon } from "@phosphor-icons/react/dist/csr/Clock";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { DesktopIcon } from "@phosphor-icons/react/dist/csr/Desktop";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { TrayIcon } from "@phosphor-icons/react/dist/csr/Tray";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import type { ReactNode } from "react";
import { COMPUTER, HANNAH, MEAGAN, PENDING, SARAH, SENT_TODAY, SHIP_BY, type Pending } from "./_fixtures";
import { Bar, Chat, ComputerLine, Scroll, Screen, ShipByChange, Tabs } from "./_parts";

const S = "remote-send-v1";

function Peek({ p }: { p: Pending }) {
  const shipBy = p === SARAH;
  return (
    <button type="button" className="rs-item" data-goto={shipBy ? `${S}/ship-by/b-outbox` : `${S}/review/b-outbox`}>
      <img className="rs-thumb" src={p.thumb} alt="" />
      <div className="rs-grow">
        <div className="rs-row">
          <span className="rs-item__name rs-grow">{p.buyer}</span>
          <span className={shipBy ? "rs-tag rs-tag--warn" : "rs-tag"}>{p.draft.kind}</span>
        </div>
        <div className="rs-soft" style={{ marginBottom: 2 }}>
          {p.item}
        </div>
        <div className="rs-item__line">
          {shipBy ? (
            <span className="rs-row" style={{ gap: 4 }}>
              <CalendarBlankIcon /> {SHIP_BY.from} → {SHIP_BY.picked}, with a note to Sarah
            </span>
          ) : p.draft.images ? (
            `1 photo · ${p.draft.text.split("\n")[2]}`
          ) : (
            p.draft.text.split("\n")[2]
          )}
        </div>
      </div>
      <CaretRightIcon className="rs-muted" style={{ alignSelf: "center" }} />
    </button>
  );
}

type Going = { p: { buyer: string; thumb: string }; kind: string; state: "sending" | "queued" | "sent" | "waiting" | "failed"; at?: string };

const GOING_ICON: Record<Going["state"], ReactNode> = {
  sending: <CircleNotchIcon weight="bold" className="rs-spin" />,
  queued: <ClockIcon weight="bold" />,
  waiting: <ClockIcon weight="bold" />,
  sent: <ChecksIcon weight="bold" />,
  failed: <WarningCircleIcon weight="bold" />,
};

function goingWords(g: Going) {
  if (g.state === "sending") return `${COMPUTER} is sending it`;
  if (g.state === "queued") return "Next in line";
  if (g.state === "waiting") return `Waiting for ${COMPUTER}`;
  if (g.state === "failed") return "Not sent · Etsy showed an error";
  return `Sent on Etsy · ${g.at}`;
}

function GoingRow({ g }: { g: Going }) {
  const cls = g.state === "sent" ? "sent" : g.state === "failed" ? "failed" : g.state === "waiting" ? "waiting" : "";
  return (
    <div className="rs-item" style={{ cursor: "default" }}>
      <img className="rs-thumb rs-thumb--round" src={g.p.thumb} alt="" style={{ width: 36, height: 36 }} />
      <div className="rs-grow">
        <div className="rs-row">
          <span className="rs-item__name rs-grow" style={{ fontSize: "var(--text-md)" }}>
            {g.p.buyer} · {g.kind}
          </span>
        </div>
        <span className={`rs-status ${cls ? `rs-status--${cls}` : ""}`} style={{ paddingInline: 0 }}>
          {GOING_ICON[g.state]}
          {goingWords(g)}
        </span>
      </div>
      {(g.state === "queued" || g.state === "waiting") && (
        <button type="button" className="btn btn-ghost btn-sm">
          Undo
        </button>
      )}
      {g.state === "failed" && (
        <button type="button" className="btn btn-secondary btn-sm" data-goto={`${S}/review/b-outbox`}>
          <ArrowCounterClockwiseIcon /> Retry
        </button>
      )}
    </div>
  );
}

const SENT: Going[] = SENT_TODAY.map((s) => ({ p: s, kind: s.kind, state: "sent", at: s.at }));

function Outbox({ state }: { state: "entry" | "sending" | "sent" | "waiting" | "failed" }) {
  const online = state !== "waiting";
  const ready = state === "entry" ? PENDING : [];
  const going: Going[] =
    state === "sending"
      ? [
          { p: MEAGAN, kind: MEAGAN.draft.kind, state: "sending" },
          { p: SARAH, kind: "Ship-by date and note", state: "queued" },
          { p: HANNAH, kind: HANNAH.draft.kind, state: "queued" },
        ]
      : state === "waiting"
        ? [
            { p: MEAGAN, kind: MEAGAN.draft.kind, state: "waiting" },
            { p: SARAH, kind: "Ship-by date and note", state: "waiting" },
            { p: HANNAH, kind: HANNAH.draft.kind, state: "waiting" },
          ]
        : [];
  const sent: Going[] =
    state === "sent"
      ? [
          { p: HANNAH, kind: HANNAH.draft.kind, state: "sent", at: "3:09 pm" },
          { p: SARAH, kind: "Ship-by date and note", state: "sent", at: "3:08 pm" },
          { p: MEAGAN, kind: MEAGAN.draft.kind, state: "sent", at: "3:07 pm" },
          ...SENT,
        ]
      : state === "failed"
        ? [
            { p: SARAH, kind: "Ship-by date and note", state: "sent", at: "3:08 pm" },
            { p: MEAGAN, kind: MEAGAN.draft.kind, state: "sent", at: "3:07 pm" },
            ...SENT,
          ]
        : SENT;
  const count = ready.length + (state === "failed" ? 1 : 0);

  return (
    <Screen>
      <div className="rs-big-title rs-row" style={{ alignItems: "flex-end" }}>
        <h1 className="rs-grow">Outbox</h1>
        <ComputerLine compact online={online} />
      </div>
      <Scroll tabs>
        {state === "waiting" && (
          <div className="rs-notice rs-notice--warn" style={{ marginBottom: "var(--space-3)" }}>
            <DesktopIcon />
            <p>
              {COMPUTER} hasn&apos;t checked in since 6:12 pm. These send as soon as Chrome is open
              there. Undo one to send it yourself with Copy & open in Etsy.
            </p>
          </div>
        )}
        {state === "failed" && (
          <>
            <div className="rs-section">
              <h2>Didn&apos;t send</h2>
            </div>
            <div className="rs-list" style={{ borderColor: "color-mix(in srgb, var(--color-danger) 40%, transparent)" }}>
              <GoingRow g={{ p: HANNAH, kind: HANNAH.draft.kind, state: "failed" }} />
              <p className="rs-soft" style={{ margin: 0, padding: "0 var(--space-3) var(--space-3) 64px" }}>
                Etsy wouldn&apos;t take the photo and the message isn&apos;t in the conversation.
                Nothing reached Hannah.
              </p>
            </div>
          </>
        )}
        {ready.length > 0 && (
          <>
            <div className="rs-section">
              <h2>Ready for you</h2>
              <span className="rs-soft">{ready.length} to review</span>
            </div>
            <div className="rs-list">
              {ready.map((p) => (
                <Peek key={p.key} p={p} />
              ))}
            </div>
            <button
              type="button"
              className="btn btn-primary rs-full"
              style={{ marginTop: "var(--space-3)" }}
              data-goto={`${S}/review/b-outbox`}
            >
              Review all {ready.length}
            </button>
          </>
        )}
        {state === "sent" && (
          <div className="rs-card" style={{ textAlign: "center", padding: "var(--space-6) var(--space-4)" }}>
            <TrayIcon style={{ fontSize: 32, color: "var(--color-accent-2-600)" }} />
            <h2 style={{ fontSize: "var(--text-lg)", marginTop: 6 }}>All sent</h2>
            <p className="rs-muted" style={{ margin: "4px 0 0" }}>
              New drafts land here when an order needs a message.
            </p>
          </div>
        )}
        {going.length > 0 && (
          <>
            <div className="rs-section">
              <h2>On its way</h2>
              <span className="rs-soft">{state === "failed" ? "" : "about a minute each"}</span>
            </div>
            <div className="rs-list">
              {going.map((g) => (
                <GoingRow key={g.p.buyer} g={g} />
              ))}
            </div>
          </>
        )}
        <div className="rs-section">
          <h2>Sent today</h2>
          <span className="rs-soft">read back from Etsy</span>
        </div>
        <div className="rs-list">
          {sent.map((g) => (
            <GoingRow key={g.p.buyer + g.at} g={g} />
          ))}
        </div>
      </Scroll>
      <Tabs on="outbox" outbox={count} />
    </Screen>
  );
}

function Review({ p, n, shipBy = false }: { p: Pending; n: number; shipBy?: boolean }) {
  return (
    <Screen>
      <Bar
        title={p.buyer}
        sub={`${n} of 3 · ${shipBy ? "Ship-by date" : p.draft.kind} · ${p.item}`}
        icon={<XIcon />}
        back={`${S}/entry/b-outbox`}
        right={
          <button type="button" className="btn btn-ghost btn-sm">
            Open order
          </button>
        }
      />
      <div style={{ display: "flex", gap: 4, padding: "0 var(--space-3)", marginTop: 8 }} aria-hidden="true">
        {[1, 2, 3].map((i) => (
          <span
            key={i}
            style={{
              flex: 1,
              height: 3,
              borderRadius: 99,
              background: i < n ? "var(--color-accent-2)" : i === n ? "var(--color-accent)" : "var(--color-neutral-300)",
            }}
          />
        ))}
      </div>
      <Scroll end={!shipBy}>
        <p className="rs-soft" style={{ margin: "0 0 var(--space-2)", textAlign: "center" }}>
          The whole Etsy conversation · {p.chat.length} messages
        </p>
        <Chat lines={p.chat} />
      </Scroll>
      <footer className="rs-foot" style={{ gap: "var(--space-3)" }}>
        {shipBy && <ShipByChange title="New ship-by date" />}
        <div className="rs-card" style={{ background: "var(--color-accent-100)", borderColor: "var(--color-accent-300)" }}>
          <div className="rs-row" style={{ marginBottom: 4 }}>
            <span className="rs-eyebrow rs-grow">Your reply · {p.draft.kind}</span>
            <button type="button" className="btn btn-ghost btn-sm">
              <PencilSimpleIcon /> Edit
            </button>
          </div>
          <div
            style={{
              maxHeight: shipBy ? 92 : 176,
              overflowY: "auto",
              whiteSpace: "pre-line",
              fontSize: "var(--text-md)",
              lineHeight: 1.5,
            }}
          >
            {p.draft.text}
          </div>
        </div>
        <div className="rs-foot__row">
          <button type="button" className="btn btn-secondary" data-goto={`${S}/ship-by/b-outbox`}>
            Skip for now
          </button>
          <button
            type="button"
            className="btn btn-primary"
            style={{ flex: 2 }}
            data-goto={shipBy ? `${S}/sending/b-outbox` : `${S}/ship-by/b-outbox`}
          >
            <CheckIcon weight="bold" /> {shipBy ? "Approve date and note" : "Approve"}
          </button>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" style={{ alignSelf: "center" }}>
          <CopyIcon /> Copy & open in Etsy instead
        </button>
      </footer>
    </Screen>
  );
}

export type BState = "entry" | "review" | "sending" | "sent" | "waiting" | "failed" | "ship-by";

export function DirectionB({ state }: { state: BState }) {
  if (state === "review") return <Review p={MEAGAN} n={1} />;
  if (state === "ship-by") return <Review p={SARAH} n={2} shipBy />;
  return <Outbox state={state} />;
}
