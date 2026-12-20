import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { DesktopApp, MixLine, PinFacts, PinImage, ReasonTag, StatusTag, StripToggle, TypeTag, Variants } from "../../components/_pinterest";
import { pendingWeek, WEEK_LONG } from "../../components/_pinterestData";
import "./_a.css";
import "./_desk.css";

export const meta = {
  title: "A · Desktop",
  viewport: "laptop",
  description: "Direction A on a laptop: the seven days as a list with inline Skip and Approve, the selected day's pin open in a side panel.",
};

const PINS = pendingWeek().map((p) => (p.id === "mon" ? { ...p, status: "approved" as const } : p));
const SEL = PINS[3]!;

export default function Frame() {
  return (
    <DesktopApp>
      <div className="page-head">
        <h1 className="page-head__title">Next week's pins</h1>
        <span className="page-head__meta">{WEEK_LONG} · each at 8 pm ET · 1 of 7 approved</span>
        <div className="page-head__actions">
          <button type="button" className="btn btn-secondary" data-goto="pinterest-shared/settings">
            Settings
          </button>
          <button type="button" className="btn btn-primary" data-goto="pinterest-a-week/after">
            <CheckIcon weight="bold" aria-hidden="true" />
            Approve the other 6
          </button>
        </div>
      </div>
      <div className="pp-split">
        <div>
          <MixLine pins={PINS} />
          <ul className="pad-list">
            {PINS.map((p) => (
              <li key={p.id} className={p.id === SEL.id ? "pad-row is-sel" : "pad-row"}>
                <span className="pad-date">
                  <b>{p.day}</b> {p.date}
                </span>
                <PinImage pin={p} badge={false} />
                <span className="pad-main">
                  <span className="pad-title">{p.titles[p.pick]}</span>
                  <span className="pp-note">
                    {p.listing} · {p.board}
                  </span>
                </span>
                <span className="pad-tags">
                  <TypeTag type={p.type} />
                  <ReasonTag pin={p} />
                </span>
                <span className="pad-act">
                  {p.status === "approved" ? (
                    <StatusTag status="approved" />
                  ) : (
                    <>
                      <button type="button" className="btn btn-secondary btn-sm">
                        Skip
                      </button>
                      <button type="button" className="btn btn-primary btn-sm">
                        Approve
                      </button>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <aside className="pp-panel" aria-label={`${SEL.day} pin`}>
          <div className="pp-panel__top">
            <PinImage pin={SEL} />
            <div>
              <h2 className="pp-panel__title">
                {SEL.day} {SEL.date}
              </h2>
              <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
                <TypeTag type={SEL.type} />
                <ReasonTag pin={SEL} />
              </div>
              <PinFacts pin={SEL} compact />
            </div>
          </div>
          <StripToggle />
          <div className="pp-actions">
            <button type="button" className="pp-action">
              <ArrowsClockwiseIcon aria-hidden="true" />
              New scene
            </button>
            <button type="button" className="pp-action">
              <PencilSimpleIcon aria-hidden="true" />
              Edit text
            </button>
          </div>
          <Variants pin={SEL} />
        </aside>
      </div>
    </DesktopApp>
  );
}
