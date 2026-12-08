import { BellRingingIcon } from "@phosphor-icons/react/dist/csr/BellRinging";
import { PhoneAdmin, Toggle } from "./_parts";

export const meta = {
  title: "Admin · Notifications, on",
  viewport: "mobile",
  description:
    "On for this iPhone: send a test, choose the kinds and the roll-up time, and remove an old device. A muted kind still counts on the badge.",
};

export default function Frame() {
  return (
    <div className="pn-frame">
      <PhoneAdmin section="notifications">
        <section className="b-panel" aria-labelledby="pn-title">
          <div className="b-panel__head">
            <div>
              <h2 className="b-panel__title" id="pn-title">
                Notifications
              </h2>
              <p className="b-panel__lede">
                A notification when an order or follow-up needs you, and the count on the Listings icon. Each iPhone
                turns them on for itself.
              </p>
            </div>
          </div>
          <p className="pn-state">
            <BellRingingIcon size={20} weight="bold" aria-hidden="true" />
            On for this iPhone
          </p>
          <div className="pn-actions">
            <button type="button" className="btn btn-secondary" data-goto="push-notifications/lock-screen">
              Send a test
            </button>
            <button type="button" className="btn btn-ghost" data-goto="push-notifications/admin-off">
              Turn off on this iPhone
            </button>
          </div>

          <h3 className="pn-group">Notify me about</h3>
          <Toggle
            label="Orders that need you"
            hint="A question, a photo to check, a proof to send, a Printify problem. One notification when several arrive at once."
            on
          />
          <Toggle label="Follow-ups due" hint="A shipped note, delivered check-in or review request ready to send." on />
          <Toggle
            label="Shop alerts"
            hint="Etsy sync failing, buyer messages not reaching the app, Etsy sign-in ending, backups failing. Once each, then in the roll-up until fixed."
            on
          />
          <Toggle label="Morning roll-up" hint="What's still waiting, once a day. Skipped when nothing is." on />
          <div className="pn-row">
            <span className="pn-row__text">
              <span className="pn-row__label">Roll-up time</span>
              <span className="pn-row__hint">Every day</span>
            </span>
            <input className="input pn-time" type="time" defaultValue="10:00" aria-label="Roll-up time" />
          </div>
          <p className="pn-row__hint">
            The badge counts every order that needs you, even kinds switched off here. Use Focus on the iPhone for quiet
            hours.
          </p>

          <h3 className="pn-group">Devices</h3>
          <div className="pn-row">
            <span className="pn-row__text">
              <span className="pn-row__label">This iPhone</span>
              <span className="pn-row__hint">Turned on today</span>
            </span>
          </div>
          <div className="pn-row">
            <span className="pn-row__text">
              <span className="pn-row__label">iPhone</span>
              <span className="pn-row__hint">Turned on November 12 · last reached November 30</span>
            </span>
            <button type="button" className="btn btn-secondary btn-sm">
              Remove
            </button>
          </div>
        </section>
      </PhoneAdmin>
    </div>
  );
}
