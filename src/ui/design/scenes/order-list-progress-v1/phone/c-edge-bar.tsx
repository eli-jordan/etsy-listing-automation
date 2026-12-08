import { OrderStatusTag } from "../../../../src/pages/orders/OrderStatusTag";
import { PROGRESS_ROWS } from "../_fixtures";
import { EdgeBar, PhoneOrders, StepCount, Thumb } from "../_parts";

export const meta = {
  title: "C · Edge bar · phone · v1",
  viewport: "mobile",
  description: "C on a phone: a segmented bar along each row's bottom edge, with the step count beside the status tag.",
};

export default function Frame() {
  return (
    <PhoneOrders>
      <ul className="m-list co-list olp-c-phone" aria-label="All orders">
        {PROGRESS_ROWS.map((row) => (
          <li key={row.receipt} className="m-row">
            <button type="button" className="m-row__main">
              <Thumb row={row} />
              <span className="co-list__text">
                <span className="co-list__id co-num">#{row.receipt}</span>
                <span className="olp-c-phone-meta">
                  <OrderStatusTag tone={row.tone} label={row.label} />
                  <StepCount row={row} />
                </span>
                <span className="co-list__sub">{`${row.buyer} · ${row.item}`}</span>
              </span>
              {row.shipBy && (
                <span className="co-list__ship co-num">
                  <span className="co-muted">Ship by</span>
                  <strong>{row.shipBy}</strong>
                </span>
              )}
            </button>
            <EdgeBar row={row} />
          </li>
        ))}
      </ul>
    </PhoneOrders>
  );
}
