import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { MinusIcon } from "@phosphor-icons/react/dist/csr/Minus";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { Switch } from "../../../src/components/ui/Switch";
import { PhonePage, TypeTag } from "../../components/_pinterest";
import { SETTINGS } from "../../components/_pinterestData";
import "./_shared.css";

export const meta = {
  title: "Pins · Settings",
  viewport: "mobile",
  description: "Pin settings shared by every direction: pins per day, batch day and time, posting time, the weekly mix and the 15-a-month AI scene budget.",
};

function Stepper({ value, label }: { value: number; label: string }) {
  return (
    <span className="ps-stepper" role="group" aria-label={label}>
      <button type="button" aria-label={`Fewer ${label}`}>
        <MinusIcon weight="bold" />
      </button>
      <output>{value}</output>
      <button type="button" aria-label={`More ${label}`}>
        <PlusIcon weight="bold" />
      </button>
    </span>
  );
}

const noop = () => {};

export default function Frame() {
  const s = SETTINGS;
  const left = s.sceneBudget - s.scenesUsed;
  return (
    <PhonePage back="Pins" backGoto="pinterest-a-week/after">
      <header className="pp-head">
        <h1 className="pp-head__title">Pinterest settings</h1>
      </header>
      <section className="pp-section">
        <h2 className="pp-section__title">Schedule</h2>
        <div className="pp-card" style={{ paddingBlock: 0 }}>
          <div className="ps-row">
            <span className="ps-row__text">
              <span className="ps-row__label">Pins per day</span>
              <span className="ps-row__hint">7 a week to review</span>
            </span>
            <Stepper value={s.perDay} label="pins per day" />
          </div>
          <label className="ps-row">
            <span className="ps-row__text">
              <span className="ps-row__label">Prepare next week</span>
              <span className="ps-row__hint">A push tells you when it's ready</span>
            </span>
            <select className="ps-select" defaultValue="sat">
              <option value="sat">Sat, 9:00 am</option>
              <option value="sun">Sun, 9:00 am</option>
            </select>
          </label>
          <label className="ps-row">
            <span className="ps-row__text">
              <span className="ps-row__label">Post at</span>
              <span className="ps-row__hint">US Eastern, when US pinners browse</span>
            </span>
            <select className="ps-select" defaultValue="20">
              <option value="20">8:00 pm ET</option>
              <option value="12">12:00 pm ET</option>
            </select>
          </label>
        </div>
      </section>
      <section className="pp-section">
        <h2 className="pp-section__title">Weekly mix</h2>
        <div className="pp-card" style={{ paddingBlock: 0 }}>
          {s.mix.map((m) => (
            <div key={m.type} className="ps-row">
              <TypeTag type={m.type} />
              <Stepper value={m.count} label={`${m.type} pins`} />
            </div>
          ))}
          <div className="ps-row">
            <span className="ps-row__text">
              <span className="ps-row__label">Shift toward what gets clicks</span>
              <span className="ps-row__hint">Waits until every type has 20+ clicks over 8 weeks</span>
            </span>
            <Switch checked onChange={noop} label="Shift toward what gets clicks" />
          </div>
        </div>
      </section>
      <section className="pp-section">
        <h2 className="pp-section__title">AI scenes</h2>
        <div className="pp-card">
          <div className="ps-sec__head">
            <span className="ps-row__label">{s.sceneBudget} a month</span>
            <Stepper value={s.sceneBudget} label="AI scenes a month" />
          </div>
          <div className="ps-meter" role="meter" aria-valuenow={s.scenesUsed} aria-valuemax={s.sceneBudget} aria-label="AI scenes used">
            <span style={{ width: `${(s.scenesUsed / s.sceneBudget) * 100}%` }} />
          </div>
          <p className="pp-note">
            {s.scenesUsed} used in December, {left} left. New scenes and regenerations both count. Resets January 1.
          </p>
        </div>
      </section>
      <button type="button" className="ps-link" data-goto="pinterest-shared/boards">
        Boards and holidays
        <CaretRightIcon aria-hidden="true" />
      </button>
    </PhonePage>
  );
}
