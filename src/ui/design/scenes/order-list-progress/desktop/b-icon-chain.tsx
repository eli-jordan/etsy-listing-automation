import { OrderStatusTag } from "../../../../src/pages/orders/OrderStatusTag";
import type { ProgressRow } from "../_fixtures";
import { NextMini } from "../_next";
import { DesktopOrders, IconChain, OrderCell, stageWord } from "../_parts";

export const meta = {
  title: "B · Icon chain",
  viewport: "laptop",
  description: "B: AI Mode's node chain under the status tag - an icon per stage, the current one breathing - with the inline Next card kept in its own column.",
};

/** `tip` pins one stage's hover card open, for the hover frames. */
export function BTable({ rows, tip }: { rows: ProgressRow[]; tip?: { receipt: number; at: number } }) {
  return (
    <table className="listings co-table ofu-table">
      <colgroup>
        <col style={{ width: "25%" }} />
        <col style={{ width: "33%" }} />
        <col />
        <col style={{ width: "64px" }} />
      </colgroup>
      <thead>
        <tr>
          <th>Order</th>
          <th>Status</th>
          <th>Next</th>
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
              <span className="olp-b-status">
                <span className="olp-b-tagline">
                  <OrderStatusTag tone={row.tone} label={row.label} />
                  <span className="olp-b-stage">{stageWord(row)}</span>
                </span>
                <IconChain row={row} label={false} tipAt={tip?.receipt === row.receipt ? tip.at : undefined} />
              </span>
            </td>
            <td className="co-small">
              <NextMini row={row} />
            </td>
            <td className="co-num co-nowrap">{row.shipBy ?? ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function Frame() {
  return <DesktopOrders table={(rows) => <BTable rows={rows} />} />;
}
