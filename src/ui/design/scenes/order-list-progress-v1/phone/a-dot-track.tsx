import { OrderStatusTag } from "../../../../src/pages/orders/OrderStatusTag";
import { PROGRESS_ROWS } from "../_fixtures";
import { DotTrack, PhoneOrders, Thumb } from "../_parts";

export const meta = {
  title: "A · Dot track · phone · v1",
  viewport: "mobile",
  description: "A on a phone: the stage dots sit beside the status tag in each stacked row.",
};

export default function Frame() {
  return (
    <PhoneOrders>
      <ul className="m-list co-list" aria-label="All orders">
        {PROGRESS_ROWS.map((row) => (
          <li key={row.receipt} className="m-row">
            <button type="button" className="m-row__main">
              <Thumb row={row} />
              <span className="co-list__text">
                <span className="co-list__id co-num">#{row.receipt}</span>
                <OrderStatusTag tone={row.tone} label={row.label} />
                <DotTrack row={row} />
                <span className="co-list__sub">{`${row.buyer} · ${row.item}`}</span>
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
    </PhoneOrders>
  );
}
