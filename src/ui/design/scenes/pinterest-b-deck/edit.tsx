import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { CalendarBlankIcon } from "@phosphor-icons/react/dist/csr/CalendarBlank";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { StripToggle } from "../../components/_pinterest";
import { CURRENT, Deck } from "./_deck";

export const meta = {
  title: "B · Edit sheet",
  viewport: "mobile",
  description: "Tapping the card raises a sheet over the deck: swipe sideways through the three wordings, new image, edit text, move day, and the layout toggle.",
};

const ORDER = [CURRENT.pick, ...CURRENT.titles.map((_, i) => i).filter((i) => i !== CURRENT.pick)];

function Sheet() {
  const pin = CURRENT;
  return (
    <>
      <div className="pb-dim" data-goto="pinterest-b-deck/review" aria-hidden="true" />
      <section className="pb-sheet" role="dialog" aria-modal="true" aria-labelledby="pb-sheet-title">
        <div className="sheet-grabber">
          <span className="sheet-grabber__bar" />
        </div>
        <div className="pb-sheet__head">
          <h2 id="pb-sheet-title" className="pb-sheet__title">
            Tuesday's pin
          </h2>
          <button type="button" className="phone-sheet__done btn-link" data-goto="pinterest-b-deck/review">
            Done
          </button>
        </div>
        <p className="pp-label">Wording · {pin.pick + 1} of {pin.titles.length}, swipe for others</p>
        <div className="pb-carousel">
          {ORDER.map((i) => [pin.titles[i]!, i] as const).map(([t, i]) => (
            <div key={t} className={i === pin.pick ? "pb-version is-on" : "pb-version"} role="radio" aria-checked={i === pin.pick} tabIndex={0}>
              <span className="pb-version__n">{i === pin.pick ? "In use" : `Version ${i + 1}`}</span>
              <span className="pb-version__title">{t}</span>
              <span className="pb-version__desc">{pin.descriptions[i]}</span>
            </div>
          ))}
        </div>
        <div className="pb-tools">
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
      </section>
    </>
  );
}

export default function Frame() {
  return <Deck overlay={<Sheet />} />;
}
