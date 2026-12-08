import { OrderStatusTag } from "../../../../src/pages/orders/OrderStatusTag";
import type { ProgressRow } from "../_fixtures";
import { DesktopOrders, DotTrack, OrderCell } from "../_parts";

export const meta = {
  title: "A · Dot track · v1",
  viewport: "laptop",
  description: "A: the Status cell keeps its tag and gains a row of stage dots underneath, the current stage ringed and named.",
};

function Table({ rows }: { rows: ProgressRow[] }) {
  return (
    <table className="listings co-table ofu-table">
      <colgroup>
        <col style={{ width: "24%" }} />
        <col style={{ width: "20%" }} />
        <col style={{ width: "20%" }} />
        <col />
        <col style={{ width: "72px" }} />
      </colgroup>
      <thead>
        <tr>
          <th>Order</th>
          <th>Item</th>
          <th>Status</th>
          <th>Next</th>
          <th>Ship by</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.receipt} className="co-row">
            <td>
              <OrderCell row={row} />
            </td>
            <td>
              {row.item}
              <br />
              <span className="co-muted co-small">{row.variant}</span>
            </td>
            <td>
              <span className="olp-a-status">
                <OrderStatusTag tone={row.tone} label={row.label} />
                <DotTrack row={row} />
              </span>
            </td>
            <td className="co-small">{row.next}</td>
            <td className="co-num co-nowrap">{row.shipBy ?? ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function Frame() {
  return <DesktopOrders table={(rows) => <Table rows={rows} />} />;
}
