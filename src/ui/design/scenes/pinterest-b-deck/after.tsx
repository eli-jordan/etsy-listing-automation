import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { PhonePage, PinImage, StatusTag } from "../../components/_pinterest";
import { approvedWeek, FAILED_REASON, WEEK } from "../../components/_pinterestData";
import "./_b.css";

export const meta = {
  title: "B · After approval",
  viewport: "mobile",
  description: "Thursday of the approved week: what needs you (the failed Wednesday pin) on top, then the week as a sideways strip of tiles with statuses.",
};

const PINS = approvedWeek();
const FAILED = PINS.find((p) => p.status === "failed")!;

export default function Frame() {
  return (
    <PhonePage back="Dashboard" more>
      <header className="pp-head">
        <h1 className="pp-head__title">This week's pins</h1>
        <p className="pp-head__meta">{WEEK} · 2 posted · 3 to come</p>
      </header>
      <section className="pp-section">
        <h2 className="pp-label">Needs you</h2>
        <div className="pb-need">
          <PinImage pin={FAILED} badge={false} />
          <div style={{ display: "grid", gap: 6, alignContent: "start" }}>
            <StatusTag status="failed" />
            <b style={{ fontSize: "var(--text-md)" }}>
              {FAILED.day} {FAILED.date} · {FAILED.listing}
            </b>
            <span className="pp-note" style={{ color: "var(--color-danger-700)" }}>
              {FAILED_REASON}
            </span>
            <div style={{ display: "flex", gap: 6 }}>
              <button type="button" className="btn btn-primary btn-sm">
                <ArrowCounterClockwiseIcon weight="bold" aria-hidden="true" />
                Retry tonight
              </button>
              <button type="button" className="btn btn-secondary btn-sm">
                Skip
              </button>
            </div>
          </div>
        </div>
      </section>
      <section className="pp-section">
        <h2 className="pp-label">The week</h2>
        <div className="pb-strip">
          {PINS.map((p) => (
            <div key={p.id} className={p.status === "posted" ? "pb-tile is-dim" : "pb-tile"}>
              {p.status === "skipped" ? <div className="pb-tile__gap">Skipped · empty</div> : <PinImage pin={p} badge={false} />}
              <span className="pb-tile__day">
                {p.day} {p.date}
              </span>
              <StatusTag status={p.status} />
            </div>
          ))}
        </div>
      </section>
      <section className="pp-section">
        <h2 className="pp-label">So far this week</h2>
        <div className="pb-sofar">
          <div>
            <b>1,240</b>impressions
          </div>
          <div>
            <b>23</b>saves
          </div>
          <div>
            <b>6</b>clicks to Etsy
          </div>
        </div>
      </section>
      <p className="pp-note">
        Next week's deck arrives Saturday at 9 am.{" "}
        <button type="button" className="btn-link" data-goto="pinterest-shared/results">
          See results
        </button>{" "}
        ·{" "}
        <button type="button" className="btn-link" data-goto="pinterest-shared/settings">
          Settings
        </button>
      </p>
    </PhonePage>
  );
}
