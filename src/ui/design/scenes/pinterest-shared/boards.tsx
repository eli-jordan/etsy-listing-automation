import { SparkleIcon } from "@phosphor-icons/react/dist/csr/Sparkle";
import { PhonePage } from "../../components/_pinterest";
import { SECTIONS } from "../../components/_pinterestData";
import "./_shared.css";

export const meta = {
  title: "Pins · Boards and holidays",
  viewport: "mobile",
  description: "Each Etsy shop section becomes a board with an optional search-friendly name, and AI maps it to a holiday the seller can change.",
};

const HOLIDAYS = ["None, all year", "New Year's Eve", "Valentine's Day", "Black History Month", "St. Patrick's Day", "Halloween", "Christmas"];

export default function Frame() {
  return (
    <PhonePage back="Settings" backGoto="pinterest-shared/settings">
      <header className="pp-head">
        <h1 className="pp-head__title">Boards and holidays</h1>
        <p className="pp-head__meta">Seasonal sections get pinned first, inside their window.</p>
      </header>
      <div style={{ display: "grid", gap: "var(--space-3)" }}>
        {SECTIONS.map((s) => (
          <section key={s.section} className="ps-sec" aria-label={s.section}>
            <div className="ps-sec__head">
              <span className="ps-sec__name">{s.section}</span>
              <span className="pp-note">{s.listings} listings</span>
            </div>
            <label className="ps-field">
              Board name
              <input type="text" defaultValue={s.board} />
            </label>
            <label className="ps-field">
              <span style={{ display: "flex", justifyContent: "space-between" }}>
                Holiday
                <span className="ps-ai">
                  <SparkleIcon weight="fill" aria-hidden="true" />
                  Picked by AI
                </span>
              </span>
              <select defaultValue={s.holiday}>
                {HOLIDAYS.map((h) => (
                  <option key={h}>{h}</option>
                ))}
              </select>
            </label>
            {s.window && <p className="pp-note">Pinned first from {s.window}</p>}
            {s.note && (
              <p className="pp-note" style={{ color: "var(--color-warning-ink)" }}>
                {s.note}, so nothing to pin yet.
              </p>
            )}
          </section>
        ))}
      </div>
    </PhonePage>
  );
}
