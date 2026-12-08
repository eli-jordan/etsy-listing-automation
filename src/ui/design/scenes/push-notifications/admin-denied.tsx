import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { PhoneAdmin } from "./_parts";

export const meta = {
  title: "Admin · Notifications, blocked",
  viewport: "mobile",
  description: "After Don't Allow: iOS won't ask again, so this says where to allow it, and Check again picks it up.",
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
          <div className="adm-warn" role="alert">
            <WarningIcon size={16} weight="fill" aria-hidden="true" />
            <span>Notifications are blocked for Listings on this iPhone, and only Settings can allow them now.</span>
          </div>
          <ol className="pn-steps">
            <li>Open the Settings app</li>
            <li>Tap Notifications, then Listings</li>
            <li>Turn on Allow Notifications and Badges</li>
          </ol>
          <div className="pn-actions">
            <button type="button" className="btn btn-primary" data-goto="push-notifications/admin-on">
              Check again
            </button>
          </div>
        </section>
      </PhoneAdmin>
    </div>
  );
}
