import { Chart } from "@marver-design/marver/content";
import { PhonePage, TypeTag } from "../../components/_pinterest";
import { CLICKS, type PinType, SAMPLE_GOAL, TOP_PINS, TOTALS, TYPE_LABEL, WEEKS } from "../../components/_pinterestData";
import "./_shared.css";

export const meta = {
  title: "Pins · Results",
  viewport: "mobile",
  description: "Eight weeks of results: outbound clicks to Etsy by pin type, impressions and saves, the 20-click test that decides the mix, and the top pins.",
};

const TYPES: PinType[] = ["app", "scene", "video"];
const sum = (t: PinType) => CLICKS[t].reduce((a, b) => a + b, 0);
const PER_WEEK: Record<PinType, number> = { app: 4, scene: 2, video: 1 };

export default function Frame() {
  return (
    <PhonePage back="Pins" backGoto="pinterest-a-week/after">
      <header className="pp-head">
        <h1 className="pp-head__title">Pin results</h1>
        <p className="pp-head__meta">Last 8 weeks, Nov 2 to Dec 27</p>
      </header>
      <section className="pp-section">
        <div className="ps-tiles">
          <div className="ps-tile">
            <b>{TOTALS.clicks}</b>clicks to Etsy
          </div>
          <div className="ps-tile">
            <b>{(TOTALS.impressions / 1000).toFixed(1)}k</b>impressions
          </div>
          <div className="ps-tile">
            <b>{TOTALS.saves}</b>saves
          </div>
        </div>
      </section>
      <section className="pp-section">
        <h2 className="pp-section__title">Clicks to Etsy by type</h2>
        <div className="ps-chart">
          <Chart
            h={220}
            option={{
              legend: { top: 0 },
              grid: { left: 28, right: 8, top: 34, bottom: 24 },
              xAxis: { type: "category", data: WEEKS },
              yAxis: { type: "value" },
              series: TYPES.map((t) => ({ name: TYPE_LABEL[t], type: "bar", stack: "clicks", data: CLICKS[t] })),
            }}
          />
        </div>
      </section>
      <section className="pp-section">
        <h2 className="pp-section__title">Which type wins</h2>
        <div className="pp-card ps-race">
          {TYPES.map((t) => {
            const n = sum(t);
            const pins = PER_WEEK[t] * 8;
            return (
              <div key={t} className="ps-race__row">
                <TypeTag type={t} />
                <div className={n >= SAMPLE_GOAL ? "ps-meter is-done" : "ps-meter is-short"}>
                  <span style={{ width: `${Math.min(100, (n / SAMPLE_GOAL) * 100)}%` }} />
                </div>
                <span className="ps-race__num">{(n / pins).toFixed(1)}/pin</span>
              </div>
            );
          })}
          <p className="pp-note">
            Video has {sum("video")} of the {SAMPLE_GOAL} clicks it needs. Until then the mix stays 4 app-made, 2 AI scenes, 1 video. App-made leads at{" "}
            {(sum("app") / 32).toFixed(1)} clicks per pin.
          </p>
        </div>
      </section>
      <section className="pp-section">
        <h2 className="pp-section__title">Top pins</h2>
        <div className="pp-card" style={{ paddingBlock: 4 }}>
          {TOP_PINS.map((p) => (
            <div key={p.title} className="ps-top">
              <img src={p.image} alt="" />
              <span>
                <span className="ps-top__title">{p.title}</span>
                <span className="pp-note">
                  {TYPE_LABEL[p.type]} · posted {p.posted}
                </span>
              </span>
              <span className="ps-top__num">
                <b>{p.clicks}</b>clicks
              </span>
            </div>
          ))}
        </div>
      </section>
    </PhonePage>
  );
}
