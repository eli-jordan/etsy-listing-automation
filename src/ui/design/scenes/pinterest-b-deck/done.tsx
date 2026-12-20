import { PhonePage, PinImage } from "../../components/_pinterest";
import { pendingWeek } from "../../components/_pinterestData";
import "./_b.css";

export const meta = {
  title: "B · Week approved",
  viewport: "mobile",
  description: "End of the deck: six pins approved, Saturday skipped and left empty, with the option to pull in a listing for it.",
};

const PINS = pendingWeek();

export default function Frame() {
  return (
    <PhonePage back="Dashboard">
      <div className="pb-done">
        <div className="pb-done__fan" aria-hidden="true">
          {PINS.map((p) => (p.id === "sat" ? <span key={p.id} className="is-gap">Sat</span> : <PinImage key={p.id} pin={p} badge={false} />))}
        </div>
        <h1 className="pp-head__title">6 pins approved</h1>
        <p className="pp-head__meta">The first posts Monday, Dec 28 at 8 pm ET. Saturday stays empty.</p>
        <button type="button" className="btn btn-secondary" style={{ marginTop: "var(--space-3)" }}>
          Pull in a listing for Saturday
        </button>
        <button type="button" className="btn btn-primary" data-goto="pinterest-b-deck/after">
          See the week
        </button>
      </div>
    </PhonePage>
  );
}
