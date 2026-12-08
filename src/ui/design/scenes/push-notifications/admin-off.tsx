import { BellSlashIcon } from "@phosphor-icons/react/dist/csr/BellSlash";
import { PhoneAdmin } from "./_parts";

export const meta = {
  title: "Admin · Notifications, off",
  viewport: "mobile",
  description: "Notifications are off on this iPhone. Each device turns them on for itself, from the Home Screen app.",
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
          <p className="pn-state pn-state--off">
            <BellSlashIcon size={20} weight="bold" aria-hidden="true" />
            Off on this iPhone
          </p>
          <div className="pn-actions">
            <button type="button" className="btn btn-primary" data-goto="push-notifications/permission">
              Turn on notifications
            </button>
          </div>
        </section>
      </PhoneAdmin>
    </div>
  );
}
