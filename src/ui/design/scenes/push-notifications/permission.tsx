import { Dashboard, TurnOnCard } from "./_parts";

export const meta = {
  title: "iPhone asks",
  viewport: "mobile",
  description: "iOS's own question, asked once. Allow opens Admin → Notifications so a test can be sent; Don't Allow shows how to undo it.",
};

export default function Frame() {
  return (
    <div className="pn-frame">
      <Dashboard card={<TurnOnCard />} />
      <div className="ios-dim">
        <div className="ios-alert" role="alertdialog" aria-label="Notifications permission">
          <div className="ios-alert__body">
            <p className="ios-alert__title">“Listings” Would Like to Send You Notifications</p>
            <p className="ios-alert__text">
              Notifications may include alerts, sounds and icon badges. These can be configured in Settings.
            </p>
          </div>
          <div className="ios-alert__actions">
            <span data-goto="push-notifications/admin-denied">Don’t Allow</span>
            <span data-goto="push-notifications/admin-on">Allow</span>
          </div>
        </div>
      </div>
    </div>
  );
}
