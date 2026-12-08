import { OrderStatusTag } from "../../../../src/pages/orders/OrderStatusTag";
import type { ProgressRow } from "../_fixtures";
import { DesktopOrders, IconChain, OrderCell } from "../_parts";

export const meta = {
  title: "B · Icon chain · v1",
  viewport: "laptop",
  description: "B: AI Mode's node chain - an icon per stage, linked; the current node breathes. Replaces the Status column; the tag moves under Next.",
};

function Table({ rows }: { rows: ProgressRow[] }) {
  return (
    <table className="listings co-table ofu-table">
      <colgroup>
        <col style={{ width: "28%" }} />
        <col style={{ width: "40%" }} />
        <col />
        <col style={{ width: "72px" }} />
      </colgroup>
      <thead>
        <tr>
          <th>Order</th>
          <th>Progress</th>
          <th>Status</th>
          <th>Ship by</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.receipt} className="co-row">
            <td>
              <OrderCell row={row} extra={<span className="olp-b-item co-small">{`${row.item} · ${row.variant}`}</span>} />
            </td>
            <td>
              <IconChain row={row} />
            </td>
            <td className="co-small">
              <OrderStatusTag tone={row.tone} label={row.label} />
              <span className="olp-b-next">{row.next}</span>
            </td>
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
