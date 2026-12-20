import { PhonePage } from "../../components/_pinterest";
import { REPLACEMENTS } from "../../components/_pinterestData";
import "./_a.css";

export const meta = {
  title: "A · Fill an empty day",
  viewport: "mobile",
  description: "Saturday was skipped: pick a listing to pull in. Listings pinned in the last 4 weeks are shown but can't be picked yet.",
};

export default function Frame() {
  return (
    <PhonePage back="Week" backGoto="pinterest-a-week/after">
      <header className="pp-head">
        <h1 className="pp-head__title">Fill Saturday, Jan 2</h1>
        <p className="pp-head__meta">The agent makes an app-made pin for the listing you pick, ready to approve.</p>
      </header>
      <div style={{ display: "grid", gap: "var(--space-2)" }}>
        {REPLACEMENTS.map((r) => (
          <div key={r.listing} className="pa-pick" role="button" tabIndex={0} aria-disabled={r.blocked || undefined} data-goto={r.blocked ? undefined : "pinterest-a-week/after"}>
            <img src={r.image} alt="" />
            <span>
              <b style={{ display: "block", fontSize: "var(--text-md)" }}>{r.listing}</b>
              <span className="pp-note">{r.why}</span>
            </span>
            {!r.blocked && <span className="btn btn-primary btn-sm">Pin this</span>}
          </div>
        ))}
      </div>
      <p className="pp-note" style={{ marginTop: "var(--space-4)" }}>
        Valentine's Day starts Jan 1, but none of its 9 listings are on Etsy yet.
      </p>
    </PhonePage>
  );
}
