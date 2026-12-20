import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { CalendarBlankIcon } from "@phosphor-icons/react/dist/csr/CalendarBlank";
import { EyeSlashIcon } from "@phosphor-icons/react/dist/csr/EyeSlash";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { PinFacts, PinImage, ReasonTag, TypeTag, Variants } from "../../components/_pinterest";
import { BoardPreview, WEEK_C } from "./_grid";

export const meta = {
  title: "C · Pin details sheet",
  viewport: "mobile",
  description: "Tapping Thursday's AI-scene pin raises a sheet over the preview: facts, new image, edit, move day, leave out, and the five wordings.",
};

const PIN = WEEK_C[3]!;

function Sheet() {
  return (
    <>
      <div className="pc-dim" data-goto="pinterest-c-grid/review" aria-hidden="true" />
      <section className="pc-sheet" role="dialog" aria-modal="true" aria-labelledby="pc-sheet-title">
        <div className="sheet-grabber">
          <span className="sheet-grabber__bar" />
        </div>
        <div className="pc-sheet__top">
          <PinImage pin={PIN} />
          <div>
            <div className="pc-sheet__head">
              <h2 id="pc-sheet-title" className="pc-sheet__title">
                Thursday
              </h2>
              <button type="button" className="phone-sheet__done btn-link" data-goto="pinterest-c-grid/review">
                Done
              </button>
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
              <TypeTag type={PIN.type} />
              <ReasonTag pin={PIN} />
            </div>
            <PinFacts pin={PIN} compact />
          </div>
        </div>
        <div className="pc-tools">
          <button type="button" className="pp-action">
            <ArrowsClockwiseIcon aria-hidden="true" />
            New scene
          </button>
          <button type="button" className="pp-action">
            <PencilSimpleIcon aria-hidden="true" />
            Edit text
          </button>
          <button type="button" className="pp-action">
            <CalendarBlankIcon aria-hidden="true" />
            Move day
          </button>
          <button type="button" className="pp-action" data-goto="pinterest-c-grid/review">
            <EyeSlashIcon aria-hidden="true" />
            Leave out
          </button>
        </div>
        <p className="pp-note" style={{ margin: "-6px 0 var(--space-3)" }}>
          A new scene uses 1 of the 4 AI scenes left this month.
        </p>
        <Variants pin={PIN} />
      </section>
    </>
  );
}

export default function Frame() {
  return <BoardPreview overlay={<Sheet />} />;
}
