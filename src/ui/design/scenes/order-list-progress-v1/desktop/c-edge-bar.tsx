import { Fragment } from "react";
import { OrderStatusTag } from "../../../../src/pages/orders/OrderStatusTag";
import type { ProgressRow } from "../_fixtures";
import { DesktopOrders, EdgeBar, OrderCell, StepCount } from "../_parts";

export const meta = {
  title: "C · Edge bar · v1",
  viewport: "laptop",
  description: "C: each row's bottom edge is its progress bar, one segment per stage across the full row; the Status cell adds “3/8 Buyer approval”.",
};

function Table({ rows }: { rows: ProgressRow[] }) {
  return (
    <table className="listings co-table ofu-table olp-c-table">
      <colgroup>
        <col style={{ width: "24%" }} />
        <col style={{ width: "20%" }} />
        <col style={{ width: "18%" }} />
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
          <Fragment key={row.receipt}>
            <tr className="co-row">
              <td>
                <OrderCell row={row} />
              </td>
              <td>
                {row.item}
                <br />
                <span className="co-muted co-small">{row.variant}</span>
              </td>
              <td>
                <OrderStatusTag tone={row.tone} label={row.label} />
                <br />
                <StepCount row={row} />
              </td>
              <td className="co-small">{row.next}</td>
              <td className="co-num co-nowrap">{row.shipBy ?? ""}</td>
            </tr>
            <tr className="olp-c-edge-row">
              <td colSpan={5}>
                <EdgeBar row={row} />
              </td>
            </tr>
          </Fragment>
        ))}
      </tbody>
    </table>
  );
}

export default function Frame() {
  return <DesktopOrders table={(rows) => <Table rows={rows} />} />;
}
