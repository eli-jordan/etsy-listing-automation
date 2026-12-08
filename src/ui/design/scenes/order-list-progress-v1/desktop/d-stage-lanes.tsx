import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { MinusIcon } from "@phosphor-icons/react/dist/csr/Minus";
import { isFinished, isWaiting, type ProgressRow } from "../_fixtures";
import { currentLane, DesktopOrders, LANE_SHORT, LANES, laneStates, OrderCell, STAGE_ICON } from "../_parts";

export const meta = {
  title: "D · Stage lanes · v1",
  viewport: "laptop",
  description: "D: the table's columns are the stages, so every order's marker sits in its stage's lane and the board reads as a pipeline. Regular orders join at Printing.",
};

function Marker({ row }: { row: ProgressRow }) {
  const lane = currentLane(row);
  const stage = laneStates(row)[lane]!;
  if (isFinished(row)) {
    const skipped = stage.state === "skipped";
    return (
      <span className={`olp-lane__marker olp-lane__marker--${skipped ? "skipped" : "complete"}`} title={skipped ? "Review not asked" : "Complete"}>
        {skipped ? <MinusIcon weight="bold" /> : <CheckIcon weight="bold" />}
      </span>
    );
  }
  const state = stage.state === "warn" ? "warn" : isWaiting(row) ? "wait" : "now";
  return (
    <span className={`olp-lane__marker olp-lane__marker--${state}`} title={stage.name}>
      {STAGE_ICON[row.custom ? stage.name : row.stages[lane - 3]!.name]}
    </span>
  );
}

function Table({ rows }: { rows: ProgressRow[] }) {
  return (
    <table className="listings co-table ofu-table olp-lanes">
      <colgroup>
        <col style={{ width: "27%" }} />
        {LANES.map((l) => (
          <col key={l} />
        ))}
        <col style={{ width: "64px" }} />
      </colgroup>
      <thead>
        <tr>
          <th>Order</th>
          {LANES.map((l) => (
            <th key={l} className="olp-lane-head">
              <span className="olp-lane-head__icon">{STAGE_ICON[l]}</span>
              {LANE_SHORT[l] ?? l}
            </th>
          ))}
          <th>Ship by</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const lanes = laneStates(row);
          const at = currentLane(row);
          const first = lanes.findIndex((s) => s !== null);
          return (
            <tr key={row.receipt} className="co-row">
              <td>
                <OrderCell
                  row={row}
                  extra={
                    <span className="olp-d-next">
                      <strong>{row.label}</strong> · {row.next}
                    </span>
                  }
                />
              </td>
              {lanes.map((s, i) => {
                const cls = [
                  "olp-lane",
                  s === null ? "olp-lane--none" : i < at ? "olp-lane--done" : i === at ? "olp-lane--at" : "",
                  i === first ? "olp-lane--first" : "",
                  i === lanes.length - 1 ? "olp-lane--last" : "",
                ].join(" ");
                return (
                  <td key={LANES[i]} className={cls}>
                    <span className="olp-lane__track" />
                    {i === at ? <Marker row={row} /> : <span className="olp-lane__pip" />}
                  </td>
                );
              })}
              <td className="co-num co-nowrap">{row.shipBy ?? ""}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export default function Frame() {
  return <DesktopOrders table={(rows) => <Table rows={rows} />} />;
}
