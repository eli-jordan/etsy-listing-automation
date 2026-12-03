import "../../../src/phone/index.css";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { useState } from "react";
import { Shell } from "./_Shell";
import { NEEDS_YOU, WAITING, orders, type Order } from "./_fixtures";
import { StateTag, rememberOrder } from "./_parts";
import "./_listing.css";

export const meta = {
  title: "Custom orders · phone",
  viewport: "mobile",
  description: "Custom orders on a phone: what needs you first, one stacked row per order. Every row opens its order.",
};

type Filter = "all" | "needs" | "waiting" | "done";

const GROUP: Record<Filter, (o: Order) => boolean> = {
  all: () => true,
  needs: (o) => NEEDS_YOU.includes(o.state),
  waiting: (o) => WAITING.includes(o.state),
  done: (o) => o.state === "shipped" || o.state === "cancelled",
};

const LABEL: Record<Filter, string> = { all: "All", needs: "Needs you", waiting: "Waiting", done: "Done" };

export default function OrdersPhone() {
  const [filter, setFilter] = useState<Filter>("needs");
  const shown = orders.filter(GROUP[filter]);
  return (
    <Shell active="orders" phone>
      <div className="page-head">
        <h1 className="page-head__title">Custom orders</h1>
        <span className="page-head__meta">Synced 14 min ago</span>
        <div className="page-head__actions">
          <button type="button" className="btn btn-ghost" aria-label="Sync orders" title="Fetch new orders and replies from Etsy now (it also runs every hour)">
            <ArrowsClockwiseIcon aria-hidden="true" />
            Sync
          </button>
        </div>
      </div>

      <div className="toolbar">
        <input className="input toolbar__search" type="text" placeholder="Search order, buyer or pet…" readOnly />
      </div>
      <div className="m-chips" role="radiogroup" aria-label="Status" style={{ marginBottom: "var(--space-3)" }}>
        {(Object.keys(LABEL) as Filter[]).map((f) => (
          <button key={f} type="button" role="radio" aria-checked={filter === f} className={filter === f ? "m-chip m-chip--on" : "m-chip"} onClick={() => setFilter(f)}>
            {LABEL[f]}
            <span className="m-chip__count co-num">{orders.filter(GROUP[f]).length}</span>
          </button>
        ))}
      </div>

      <ul className="co-phone-list" aria-label={`${LABEL[filter]} orders`} style={{ listStyle: "none", margin: 0, padding: 0, gap: 0 }}>
        {shown.map((o) => (
          <li key={o.receipt} className="co-phone-row" data-route="custom-orders/order" onClick={() => rememberOrder(o.receipt)}>
            <img className="co-thumb" src={o.photo} alt="" />
            <span className="cop-row__main">
              <span className="cop-row__top">
                <span className="co-phone-row__title co-num">#{o.receipt}</span>
              </span>
              <StateTag state={o.state} />
              <span className="co-phone-row__sub co-muted">
                {o.listing} · {o.variant}
              </span>
              <span className="cop-row__note">{o.note}</span>
            </span>
            <span className="cop-row__ship co-num">
              <span className="co-muted">Ship by</span>
              <strong>{o.shipBy}</strong>
            </span>
          </li>
        ))}
      </ul>
    </Shell>
  );
}
