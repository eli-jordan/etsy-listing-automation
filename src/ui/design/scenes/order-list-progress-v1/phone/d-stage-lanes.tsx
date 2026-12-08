import { OrderStatusTag } from "../../../../src/pages/orders/OrderStatusTag";
import { isFinished, PROGRESS_ROWS, type ProgressRow } from "../_fixtures";
import { currentLane, LANE_SHORT, LANES, laneStates, PhoneOrders, STAGE_ICON, Thumb } from "../_parts";

export const meta = {
  title: "D · Stage lanes · phone · v1",
  viewport: "mobile",
  description: "D on a phone: the lanes fold into a stage strip with a count per stage (tap to filter), and the list groups orders by the stage they're at.",
};

const active = PROGRESS_ROWS.filter((r) => !isFinished(r));

function MiniLanes({ row }: { row: ProgressRow }) {
  const at = currentLane(row);
  return (
    <span className="olp-mini-lanes" aria-hidden="true">
      {laneStates(row).map((s, i) => (
        <span key={i} className={s === null ? "is-none" : i < at ? "is-done" : i === at ? "is-at" : ""} />
      ))}
    </span>
  );
}

export default function Frame() {
  return (
    <PhoneOrders chips={false}>
      <div className="olp-strip" role="group" aria-label="Orders by stage">
        {LANES.map((lane, i) => {
          const here = active.filter((r) => currentLane(r) === i);
          const hot = here.some((r) => r.group === "needs_you");
          return (
            <button key={lane} type="button" className={`olp-strip__stage${here.length ? " olp-strip__stage--busy" : ""}${hot ? " olp-strip__stage--hot" : ""}`}>
              <span className="olp-strip__icon">
                {STAGE_ICON[lane]}
                {here.length > 0 && <span className="olp-strip__n">{here.length}</span>}
              </span>
              {LANE_SHORT[lane] ?? lane}
            </button>
          );
        })}
      </div>
      {LANES.map((lane, i) => {
        const here = active.filter((r) => currentLane(r) === i);
        if (here.length === 0) return null;
        return (
          <section key={lane}>
            <h2 className="olp-stage-group">
              {STAGE_ICON[lane]} {lane} <span className="co-muted co-num">{here.length}</span>
            </h2>
            <ul className="m-list co-list" aria-label={`At ${lane}`}>
              {here.map((row) => (
                <li key={row.receipt} className="m-row">
                  <button type="button" className="m-row__main">
                    <Thumb row={row} />
                    <span className="co-list__text">
                      <span className="co-list__id co-num">#{row.receipt}</span>
                      <OrderStatusTag tone={row.tone} label={row.label} />
                      <span className="co-list__sub">{`${row.buyer} · ${row.item}`}</span>
                      <MiniLanes row={row} />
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
          </section>
        );
      })}
    </PhoneOrders>
  );
}
