import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { StatusChips } from "../../../src/pages/phoneLists/StatusChips";
import { OrderStatusTag } from "../../../src/pages/orders/OrderStatusTag";
import { ROWS } from "./_fixtures";
import { Shell, Thumb, rowFrame } from "./_parts";

export const meta = {
  title: "Orders · phone",
  viewport: "mobile",
  description:
    "The merged Orders list on a phone: what needs you first, one stacked row per order; rows with a message due say so.",
};

const LABELS = { needs_you: "Needs you", waiting: "Waiting", done: "Done" } as const;

export default function Frame() {
  const shown = ROWS.filter((r) => r.group === "needs_you");
  return (
    <Shell phone>
      <div className="page-head">
        <h1 className="page-head__title">Orders</h1>
      </div>
      <div className="toolbar">
        <input className="input toolbar__search" type="text" placeholder="Search orders…" aria-label="Search orders" />
      </div>
      <div className="co-phone-filters">
        <StatusChips statuses={ROWS.map((r) => r.group)} labels={LABELS} value="needs_you" onChange={() => {}} />
      </div>
      <ul className="m-list co-list" aria-label="Orders that need you">
        {shown.map((row) => (
          <li key={row.receipt} className="m-row">
            <button type="button" className="m-row__main" data-goto={rowFrame(row) === "orders-follow-ups/regular-order/a-current" ? "orders-follow-ups/phone-order" : undefined}>
              <Thumb row={row} />
              <span className="co-list__text">
                <span className="co-list__id co-num">#{row.receipt}</span>
                <OrderStatusTag tone={row.tone} label={row.label} />
                <span className="co-list__sub">{`${row.buyer} · ${row.item}`}</span>
                <span className="co-list__next">
                  {row.send && <PaperPlaneTiltIcon aria-hidden="true" />} {row.next}
                </span>
              </span>
              {row.shipBy && (
                <span className="co-list__ship co-num">
                  <span className="co-muted">Ship by</span>
                  <strong>{row.shipBy}</strong>
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </Shell>
  );
}
