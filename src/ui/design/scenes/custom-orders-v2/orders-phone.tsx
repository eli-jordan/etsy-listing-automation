import "../../../src/phone/index.css";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { Shell } from "./_Shell";
import { NEEDS_YOU, WAITING, orders } from "./_fixtures";
import { StateTag, orderFrame } from "./_parts";
import "./_listing.css";

export const meta = {
  title: "Orders · phone · v2",
  viewport: "mobile",
  description: "The Orders page on a phone: what needs you first, one stacked row per order.",
};

export default function OrdersPhone() {
  const needs = orders.filter((o) => NEEDS_YOU.includes(o.state));
  const waiting = orders.filter((o) => WAITING.includes(o.state));
  const done = orders.filter((o) => o.state === "shipped");
  const chips = [
    { label: "All", count: orders.length, on: false },
    { label: "Needs you", count: needs.length, on: true },
    { label: "Waiting", count: waiting.length, on: false },
    { label: "Done", count: done.length, on: false },
  ];
  return (
    <Shell active="orders" phone>
      <div className="page-head">
        <h1 className="page-head__title">Orders</h1>
        <span className="page-head__meta">Checked 14 min ago</span>
      </div>

      <div className="toolbar">
        <input className="input toolbar__search" type="text" placeholder="Search order, buyer or pet…" readOnly />
      </div>
      <div className="m-chips" role="radiogroup" aria-label="Status" style={{ marginBottom: "var(--space-3)" }}>
        {chips.map((c) => (
          <button key={c.label} type="button" role="radio" aria-checked={c.on} className={c.on ? "m-chip m-chip--on" : "m-chip"}>
            {c.label}
            <span className="m-chip__count co-num">{c.count}</span>
          </button>
        ))}
      </div>

      <ul className="co-phone-list" aria-label="Orders that need you" style={{ listStyle: "none", margin: 0, padding: 0, gap: 0 }}>
        {needs.map((o) => (
          <li key={o.receipt} className="co-phone-row" data-goto={orderFrame(o, true)} style={orderFrame(o, true) ? undefined : { cursor: "default" }}>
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

      <div className="cop-more">
        <button type="button">
          <span>
            Waiting <span className="co-muted">· on the buyer or a generation</span>
          </span>
          <span className="co-muted co-num" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            {waiting.length} <CaretRightIcon aria-hidden="true" />
          </span>
        </button>
        <button type="button">
          <span>
            Done <span className="co-muted">· this week</span>
          </span>
          <span className="co-muted co-num" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            {done.length} <CaretRightIcon aria-hidden="true" />
          </span>
        </button>
      </div>
    </Shell>
  );
}
