import { StatusChips } from "../../../src/pages/phoneLists/StatusChips";
import { OrderStatusTag } from "../../../src/pages/orders/OrderStatusTag";
import { NEEDS_YOU } from "./_fixtures";
import { PhoneApp } from "./_parts";

export const meta = {
  title: "Orders · Needs you",
  viewport: "mobile",
  description: "Where a summary or the roll-up opens: Orders on Needs you. Its count is the badge's count.",
};

type Group = "needs_you" | "waiting" | "done";
const LABELS: Record<Group, string> = { needs_you: "Needs you", waiting: "Waiting", done: "Done" };
const STATUSES: Group[] = [
  ...NEEDS_YOU.map((): Group => "needs_you"),
  ...Array.from({ length: 6 }, (): Group => "waiting"),
  ...Array.from({ length: 14 }, (): Group => "done"),
];

export default function Frame() {
  return (
    <div className="pn-frame">
      <PhoneApp active="orders">
        <div className="page-head">
          <h1 className="page-head__title">Orders</h1>
        </div>
        <div className="toolbar">
          <input className="input toolbar__search" type="text" placeholder="Search orders…" aria-label="Search orders" />
        </div>
        <div className="co-phone-filters">
          <StatusChips statuses={STATUSES} labels={LABELS} value="needs_you" onChange={() => {}} />
        </div>
        <ul className="m-list co-list" aria-label="Orders that need you">
          {NEEDS_YOU.map((row) => (
            <li key={row.receipt} className="m-row">
              <button type="button" className="m-row__main" data-goto={row.goto}>
                <img className="co-thumb" src={row.thumb} alt="" />
                <span className="co-list__text">
                  <span className="co-list__id co-num">#{row.receipt}</span>
                  <OrderStatusTag tone={row.tone} label={row.label} />
                  <span className="co-list__sub">{`${row.buyer} · ${row.item}`}</span>
                  <span className="co-list__next">{row.next}</span>
                </span>
                <span className="co-list__ship co-num">
                  <span className="co-muted">Ship by</span>
                  <strong>{row.shipBy}</strong>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </PhoneApp>
    </div>
  );
}
