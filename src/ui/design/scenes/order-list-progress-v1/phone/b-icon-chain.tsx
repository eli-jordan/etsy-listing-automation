import { OrderStatusTag } from "../../../../src/pages/orders/OrderStatusTag";
import { PROGRESS_ROWS } from "../_fixtures";
import { IconChain, PhoneOrders, Thumb } from "../_parts";

export const meta = {
  title: "B · Icon chain · phone · v1",
  viewport: "mobile",
  description: "B on a phone: a compact icon chain under the status tag, the current stage named after it.",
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
                <IconChain row={row} compact />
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
