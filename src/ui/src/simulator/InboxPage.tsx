// The fake inbox, in Etsy's markup: a toolbar with Mark Unread and Mark Read, and one card per
// buyer with a checkbox, a "/messages/<id>" link and the read or unread label the extension
// reads (src/browser-extension/chrome/src/etsy/selectors.ts).
import { useState } from "react";
import { markConversations, type Overview, type Summary } from "./api";
import type { Say } from "./events";
import { shortDate, statusLabel, statusTone, timeLabel } from "./format";
import { onLink } from "./navigation";
import { errorMessage } from "../errors";

interface Props {
  overview: Overview | null;
  refresh: () => Promise<unknown>;
  say: Say;
}

export function InboxPage({ overview, refresh, say }: Props) {
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const rows = overview?.conversations ?? [];

  const toggle = (receipt: number) =>
    setPicked((now) => {
      const next = new Set(now);
      if (next.has(receipt)) next.delete(receipt);
      else next.add(receipt);
      return next;
    });

  const mark = async (unread: boolean) => {
    if (picked.size === 0) return;
    try {
      await markConversations([...picked], unread);
      setPicked(new Set());
      await refresh();
    } catch (error) {
      say({ text: errorMessage(error), error: true });
    }
  };

  if (overview && rows.length === 0) {
    return (
      <main id="main-content" className="sim-empty">
        <h2>No buyers yet</h2>
        <p>
          Every conversation starts with a purchase. Pick a custom listing and fill in what the
          buyer would at checkout.
        </p>
        <a
          className="btn btn-primary"
          href="/simulator/purchase"
          onClick={onLink("/simulator/purchase")}
        >
          New buyer purchase
        </a>
      </main>
    );
  }

  return (
    <main id="main-content" className="sim-inbox">
      <div className="conversations-subapp">
        <div className="toolbar sim-toolbar">
          <span className="sim-toolbar__title">Inbox</span>
          <button
            type="button"
            className="sim-etsy-btn"
            onClick={() => void mark(true)}
            disabled={picked.size === 0}
          >
            Mark Unread
          </button>
          <button
            type="button"
            className="sim-etsy-btn"
            onClick={() => void mark(false)}
            disabled={picked.size === 0}
          >
            Mark Read
          </button>
        </div>
        <ul className="sim-rows">
          {rows.map((row) => (
            <Row key={row.receipt} row={row} picked={picked.has(row.receipt)} toggle={toggle} />
          ))}
        </ul>
      </div>
    </main>
  );
}

function Row({
  row,
  picked,
  toggle,
}: {
  row: Summary;
  picked: boolean;
  toggle: (receipt: number) => void;
}) {
  const path = `/messages/${row.receipt}`;
  const when = isToday(row.last_at) ? timeLabel(row.last_at) : shortDate(row.last_at);
  const status = row.order?.status;
  const followed = row.phase === "follow_ups" && row.follow_up;
  const label = followed || (status ? statusLabel(status) : "Not taken in yet");
  return (
    <li className={row.unread ? "convo-card sim-row sim-row--unread" : "convo-card sim-row"}>
      <input
        type="checkbox"
        data-clg-id="WtCheckbox"
        aria-label="Select conversation"
        checked={picked}
        onChange={() => toggle(row.receipt)}
      />
      {/* Etsy lists a conversation only once someone writes: before that the row is the
          simulator's own, which the extension's hourly check doesn't open. */}
      <a
        className={row.last_message === null ? "sim-row__link" : "convo-card-link sim-row__link"}
        href={path}
        onClick={onLink(path)}
      >
        <span className="screen-reader-only">{row.unread ? "unread message" : "read message"}</span>
        <span className="sim-avatar" aria-hidden="true">
          {row.buyer.charAt(0).toUpperCase()}
        </span>
        <span className="sim-row__name">{row.buyer}</span>
        <span className="sim-row__text">
          {row.last_sender === "seller" ? "You: " : ""}
          {row.last_message ?? "Order placed, no messages yet"}
        </span>
        <span className="sim-status">
          <span className={`sim-dot sim-dot--${followed ? "done" : statusTone(status)}`} />
          {label}
        </span>
        <span className="sim-row__time">{when}</span>
      </a>
    </li>
  );
}

function isToday(iso: string): boolean {
  return new Date(iso).toDateString() === new Date().toDateString();
}
