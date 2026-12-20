import { GlassBar, MixLine, PhonePage } from "../../components/_pinterest";
import { pendingWeek, WEEK_LONG } from "../../components/_pinterestData";
import { DayRow } from "./_row";

export const meta = {
  title: "A · Review the week",
  viewport: "mobile",
  description: "Pending week as seven day rows; Monday already approved, the rest wait with inline Skip and Approve, and a sticky Approve-all bar.",
};

const PINS = pendingWeek().map((p) => (p.id === "mon" ? { ...p, status: "approved" as const } : p));

export default function Frame() {
  return (
    <PhonePage
      back="Dashboard"
      more
      bar={
        <GlassBar>
          <span className="pp-bar__text">
            <strong>1 of 7 approved</strong>
            Nothing posts until you approve it
          </span>
          <button type="button" className="btn btn-primary" data-goto="pinterest-a-week/after">
            Approve the other 6
          </button>
        </GlassBar>
      }
    >
      <header className="pp-head">
        <h1 className="pp-head__title">Next week's pins</h1>
        <p className="pp-head__meta">{WEEK_LONG} · each at 8 pm ET</p>
      </header>
      <MixLine pins={PINS} />
      <ol className="pa-days">
        {PINS.map((p) => (
          <DayRow key={p.id} pin={p} />
        ))}
      </ol>
    </PhonePage>
  );
}
