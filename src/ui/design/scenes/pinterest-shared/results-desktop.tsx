import { Chart } from "@marver-design/marver/content";
import { DesktopApp, TypeTag } from "../../components/_pinterest";
import { CLICKS, type PinType, SAMPLE_GOAL, TOP_PINS, TOTALS, TYPE_LABEL, WEEKS } from "../../components/_pinterestData";
import "./_shared.css";

export const meta = {
  title: "Pins · Results, desktop",
  viewport: "laptop",
  description: "Results on a laptop: totals, clicks to Etsy by pin type over 8 weeks beside the 20-click test, and the top pins.",
};

const TYPES: PinType[] = ["app", "scene", "video"];
const sum = (t: PinType) => CLICKS[t].reduce((a, b) => a + b, 0);
const PER_WEEK: Record<PinType, number> = { app: 4, scene: 2, video: 1 };

export default function Frame() {
  return (
    <DesktopApp>
      <div className="page-head">
        <h1 className="page-head__title">Pin results</h1>
        <span className="page-head__meta">Last 8 weeks, Nov 2 to Dec 27</span>
        <div className="page-head__actions">
          <button type="button" className="btn btn-secondary" data-goto="pinterest-shared/settings">
            Settings
          </button>
        </div>
      </div>
      <div className="ps-tiles" style={{ gridTemplateColumns: "repeat(4, 1fr)", marginBottom: "var(--space-6)" }}>
        <div className="ps-tile">
          <b>{TOTALS.clicks}</b>clicks to Etsy
        </div>
        <div className="ps-tile">
          <b>{TOTALS.impressions.toLocaleString("en-US")}</b>impressions
        </div>
        <div className="ps-tile">
          <b>{TOTALS.saves}</b>saves
        </div>
        <div className="ps-tile">
          <b>56</b>pins posted
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 340px", gap: "var(--space-6)", alignItems: "start" }}>
        <section>
          <h2 className="pp-section__title">Clicks to Etsy by type</h2>
          <Chart
            h={300}
            option={{
              legend: { top: 0 },
              grid: { left: 32, right: 8, top: 34, bottom: 24 },
              xAxis: { type: "category", data: WEEKS },
              yAxis: { type: "value" },
              series: TYPES.map((t) => ({ name: TYPE_LABEL[t], type: "bar", stack: "clicks", data: CLICKS[t] })),
            }}
          />
        </section>
        <section>
          <h2 className="pp-section__title">Which type wins</h2>
          <div className="pp-card ps-race">
            {TYPES.map((t) => {
              const n = sum(t);
              return (
                <div key={t} className="ps-race__row">
                  <TypeTag type={t} />
                  <div className={n >= SAMPLE_GOAL ? "ps-meter is-done" : "ps-meter is-short"}>
                    <span style={{ width: `${Math.min(100, (n / SAMPLE_GOAL) * 100)}%` }} />
                  </div>
                  <span className="ps-race__num">{(n / (PER_WEEK[t] * 8)).toFixed(1)}/pin</span>
                </div>
              );
            })}
            <p className="pp-note">
              Video has {sum("video")} of the {SAMPLE_GOAL} clicks it needs. Until then the mix stays 4 app-made, 2 AI scenes, 1 video.
            </p>
          </div>
        </section>
      </div>
      <h2 className="pp-section__title" style={{ marginTop: "var(--space-6)" }}>
        Top pins
      </h2>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "var(--space-4)" }}>
        {TOP_PINS.map((p) => (
          <div key={p.title} className="ps-top pp-card" style={{ borderBottom: "1px solid var(--color-divider)", padding: "var(--space-2) var(--space-3) var(--space-2) var(--space-2)" }}>
            <img src={p.image} alt="" />
            <span>
              <span className="ps-top__title">{p.title}</span>
              <span className="pp-note">
                {TYPE_LABEL[p.type]} · {p.saves} saves
              </span>
            </span>
            <span className="ps-top__num">
              <b>{p.clicks}</b>clicks
            </span>
          </div>
        ))}
      </div>
    </DesktopApp>
  );
}
