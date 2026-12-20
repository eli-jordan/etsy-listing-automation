import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { CalendarBlankIcon } from "@phosphor-icons/react/dist/csr/CalendarBlank";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { DesktopApp, PinFacts, PinImage, ReasonTag, StripToggle, TypeTag, Variants, WeekDots } from "../../components/_pinterest";
import { CURRENT, WEEK_B } from "./_deck";
import "./_b.css";

export const meta = {
  title: "B · Desktop",
  viewport: "laptop",
  description: "Direction B on a laptop: one pin at a time with its wordings beside it; arrow keys skip and approve, the rest of the week waits on the right.",
};

export default function Frame() {
  const pin = CURRENT;
  return (
    <DesktopApp>
      <div className="page-head">
        <h1 className="page-head__title">Next week's pins</h1>
        <span className="page-head__meta">Pin 2 of 7 · {pin.day} {pin.date}, 8 pm ET</span>
        <div className="page-head__actions">
          <button type="button" className="btn btn-ghost" data-goto="pinterest-b-deck/done">
            Approve all 6 left
          </button>
        </div>
      </div>
      <WeekDots pins={WEEK_B} current={pin.id} />
      <div className="pbd">
        <div className="pbd-card">
          <div className="pbd-left">
            <PinImage pin={pin} />
          <div className="pbd-keys">
            <button type="button" className="btn btn-secondary">
              <XIcon weight="bold" aria-hidden="true" />
              Skip <span className="pp-kbd">←</span>
            </button>
            <button type="button" className="btn btn-primary" data-goto="pinterest-b-deck/done">
              <CheckIcon weight="bold" aria-hidden="true" />
              Approve <span className="pp-kbd">→</span>
            </button>
            <span className="pp-note">
              <span className="pp-kbd">1</span>–<span className="pp-kbd">3</span> pick a wording · <span className="pp-kbd">E</span> edit text
            </span>
          </div>
          </div>
          <div className="pbd-info">
            <div className="pb-card__tags">
              <TypeTag type={pin.type} />
              <ReasonTag pin={pin} />
            </div>
            <PinFacts pin={pin} />
            <Variants pin={pin} />
            <div className="pb-tools" style={{ margin: 0 }}>
              <button type="button" className="pp-action">
                <ArrowsClockwiseIcon aria-hidden="true" />
                New video
              </button>
              <button type="button" className="pp-action">
                <PencilSimpleIcon aria-hidden="true" />
                Edit text
              </button>
              <button type="button" className="pp-action">
                <CalendarBlankIcon aria-hidden="true" />
                Move day
              </button>
            </div>
            <StripToggle />
          </div>
        </div>
        <aside className="pbd-next" aria-label="Still to review">
          <p className="pp-label">Up next</p>
          {WEEK_B.slice(2, 4).map((p) => (
            <div key={p.id} className="pbd-thumb">
              <PinImage pin={p} badge={false} />
              <span className="pp-note">
                {p.day} · {p.listing}
              </span>
            </div>
          ))}
        </aside>
      </div>
    </DesktopApp>
  );
}
