// Etsy's sold-order page, shaped as the extension reads Etsy's (its etsy/selectors.ts): the
// order's drawer with its Order actions menu, whose Update ship by date opens Etsy's dialog,
// and Message buyer, which opens a reply box in the drawer that Etsy fills with the order's
// link. The test app's Send buttons land here, and the extension sends from it. The order's
// number and its menu sit directly in the drawer, which is how the extension finds the order.
import { useState } from "react";
import { errorMessage } from "../errors";
import { ReplyBox } from "./ConversationPage";
import { moveShipBy, sendMessage, type Overview } from "./api";
import type { Say } from "./events";
import { statusLabel } from "./format";
import { onLink } from "./navigation";

const DAY_MS = 86_400_000;
/** The days Etsy's dialog offers around the order's own date. */
const EARLIER = 5;
const LATER = 21;
const ETSYS_NOTE = "Your order's ship by date has changed. Thanks for your patience!";

const dayName = (at: number) =>
  new Date(at).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

function optionLabel(days: number, at: number): string {
  if (days === 0) return `Original ship by date - ${dayName(at)}`;
  return `${days > 0 ? "+" : ""}${days} days - ${dayName(at)}`;
}

/** Etsy's dialog: its dates are epoch seconds at the order's own time of day. */
function ShipByDialog({
  receipt,
  shipBy,
  close,
  say,
}: {
  receipt: number;
  shipBy: string;
  close: () => void;
  say: Say;
}) {
  const original = Date.parse(shipBy);
  const [date, setDate] = useState(String(original / 1000));
  const [note, setNote] = useState(ETSYS_NOTE);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      await moveShipBy(receipt, new Date(Number(date) * 1000).toISOString(), note);
      close();
    } catch (error) {
      say({ text: errorMessage(error), error: true });
    }
  };
  const days = Array.from({ length: EARLIER + LATER + 1 }, (_, i) => i - EARLIER);
  return (
    <div className="sim-dialog" role="dialog" aria-modal="true" aria-labelledby="sim-ship-by">
      <h2 id="sim-ship-by">Update ship by date</h2>
      <form className="sim-form" onSubmit={(event) => void submit(event)}>
        <label htmlFor="shipByDate">New ship by date</label>
        <select
          id="shipByDate"
          name="shipByDate"
          value={date}
          onChange={(event) => setDate(event.target.value)}
        >
          {days.map((n) => {
            const at = original + n * DAY_MS;
            return (
              <option key={n} value={String(at / 1000)}>
                {optionLabel(n, at)}
              </option>
            );
          })}
        </select>
        <label htmlFor="noteMessage">Note to buyer</label>
        <textarea
          id="noteMessage"
          name="noteMessage"
          className="sim-textarea"
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
        <div className="sim-toolbar-row">
          <button type="button" className="sim-etsy-btn" onClick={close}>
            Cancel
          </button>
          <button type="submit" className="sim-send">
            Update and message buyer
          </button>
        </div>
      </form>
    </div>
  );
}

export function OrderPage({
  receipt,
  overview,
  refresh,
  say,
}: {
  receipt: number;
  overview: Overview | null;
  refresh: () => Promise<unknown>;
  say: Say;
}) {
  const row = overview?.conversations.find((c) => c.receipt === receipt);
  const kind = /studio-assist=([a-z-]+)/.exec(location.hash)?.[1];
  const [menu, setMenu] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [composing, setComposing] = useState(false);
  const buyer = row?.buyer ?? "Unknown buyer";
  const path = `/messages/${receipt}`;
  const send = async (text: string, files: File[]) => {
    await sendMessage(receipt, "seller", text, files);
    setComposing(false);
    await refresh();
  };
  return (
    <div className="sim-etsy">
      <header className="sim-etsy__header">
        <span className="sim-etsy__title">Orders</span>
      </header>
      <main className="sim-orders">
        {kind && (
          <div className="sim-handoff" role="status">
            The Listings extension will offer the <strong>{kind.replaceAll("-", " ")}</strong> in
            this buyer's conversation. Open it with <em>Message buyer</em>.
          </div>
        )}
        <aside className="sim-drawer" aria-label={`Order from ${buyer}`}>
          <span className="sim-avatar sim-avatar--lg" aria-hidden="true">
            {buyer.charAt(0).toUpperCase()}
          </span>
          <h2 className="sim-main__name">Order from {buyer}</h2>
          <a href={`/your/orders/sold?order_id=${receipt}`}>#{receipt}</a>
          <div className="sim-muted">
            {row?.order ? statusLabel(row.order.status) : "Not taken in yet"}
          </div>
          <div className="sim-menu">
            <button
              type="button"
              className="sim-icon-btn"
              aria-label="Order actions"
              aria-expanded={menu}
              onClick={() => setMenu((open) => !open)}
            >
              ⋯
            </button>
            {menu && (
              <div role="menu" className="sim-menu__items">
                <button
                  type="button"
                  role="menuitem"
                  disabled={!row?.ship_by}
                  onClick={() => {
                    setMenu(false);
                    setDialog(true);
                  }}
                >
                  Update ship by date
                </button>
              </div>
            )}
          </div>
          <div className="sim-drawer__messages">
            {composing ? (
              <ReplyBox
                hidden={false}
                send={send}
                say={say}
                initial={`${location.origin}/your/purchases/${receipt}`}
              />
            ) : (
              <>
                <a href={path} onClick={onLink(path)}>
                  Message history
                </a>
                <button type="button" className="sim-etsy-btn" onClick={() => setComposing(true)}>
                  Message buyer
                </button>
              </>
            )}
          </div>
        </aside>
      </main>
      {dialog && row?.ship_by && (
        <ShipByDialog
          receipt={receipt}
          shipBy={row.ship_by}
          close={() => setDialog(false)}
          say={say}
        />
      )}
    </div>
  );
}
