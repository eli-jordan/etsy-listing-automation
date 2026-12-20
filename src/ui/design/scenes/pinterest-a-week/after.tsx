import { PhonePage } from "../../components/_pinterest";
import { approvedWeek, WEEK } from "../../components/_pinterestData";
import { DayRow } from "./_row";

export const meta = {
  title: "A · After approval",
  viewport: "mobile",
  description: "Thursday morning of the approved week: Mon and Tue posted, Wed failed with Retry, Sat left empty after a skip, the rest scheduled.",
};

const PINS = approvedWeek();

export default function Frame() {
  return (
    <PhonePage back="Dashboard" more>
      <header className="pp-head">
        <h1 className="pp-head__title">This week's pins</h1>
        <p className="pp-head__meta">{WEEK} · 2 posted · 1 failed · 3 scheduled</p>
      </header>
      <ol className="pa-days">
        {PINS.map((p) => (
          <DayRow key={p.id} pin={p} after />
        ))}
      </ol>
      <p className="pp-note" style={{ marginTop: "var(--space-4)" }}>
        Next week's pins arrive Saturday at 9 am.{" "}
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
