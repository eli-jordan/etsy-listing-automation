// Direction A's pin page: the pin large, then everything about it on one scrolling page.
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { GlassBar, PhonePage, PinFacts, PinImage, ReasonTag, StripToggle, TypeTag, Variants } from "../../components/_pinterest";
import { PINS } from "../../components/_pinterestData";
import "./_a.css";

const PIN = PINS[0]!;
const DAYS: [string, string, boolean][] = [
  ["Mon", "28", true],
  ["Tue", "29", false],
  ["Wed", "30", false],
  ["Thu", "31", false],
  ["Fri", "1", false],
  ["Sat", "2", false],
  ["Sun", "3", false],
];

export function EditPage({ strip }: { strip: boolean }) {
  return (
    <PhonePage
      back="Week"
      backGoto="pinterest-a-week/review"
      more
      bar={
        <GlassBar>
          <button type="button" className="btn btn-secondary" data-goto="pinterest-a-week/review">
            Skip
          </button>
          <span className="pp-bar__text" />
          <button type="button" className="btn btn-primary" data-goto="pinterest-a-week/review">
            <CheckIcon weight="bold" aria-hidden="true" />
            Approve Monday
          </button>
        </GlassBar>
      }
    >
      <PinImage pin={PIN} strip={strip} className="pa-edit-img" />
      <div className="pp-section">
        <StripToggle on={strip} goto={strip ? "pinterest-a-week/edit" : "pinterest-a-week/edit-strip"} />
      </div>
      <div className="pp-section">
        <div className="pa-card__tags" style={{ marginBottom: "var(--space-2)" }}>
          <TypeTag type={PIN.type} />
          <ReasonTag pin={PIN} />
        </div>
        <PinFacts pin={PIN} />
      </div>
      <div className="pp-section pp-actions">
        <button type="button" className="pp-action">
          <ArrowsClockwiseIcon aria-hidden="true" />
          New image
        </button>
        <button type="button" className="pp-action">
          <PencilSimpleIcon aria-hidden="true" />
          Edit text
        </button>
      </div>
      <div className="pp-section">
        <p className="pp-label">Move to another day</p>
        <div className="pp-daychips">
          {DAYS.map(([d, n, on]) => (
            <button key={d} type="button" className={on ? "pp-daychip is-on" : "pp-daychip is-taken"} aria-pressed={on}>
              {d}
              <b>{n}</b>
            </button>
          ))}
        </div>
        <p className="pp-note" style={{ marginTop: 6 }}>
          Moving onto a taken day swaps the two pins.
        </p>
      </div>
      <div className="pp-section">
        <Variants pin={PIN} />
      </div>
    </PhonePage>
  );
}
