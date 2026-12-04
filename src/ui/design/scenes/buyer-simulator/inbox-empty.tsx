import { Page, go } from "./_parts";

export const meta = {
  title: "Inbox · empty",
  viewport: "laptop",
  description: "Wireframe. First launch or just after --reset: no fake buyers yet, so the only way in is a purchase.",
};

export default function Frame() {
  return (
    <Page path="/simulator/messages">
      <div className="wf-etsy wf-etsy--two">
        <nav className="wf-nav">
          <div className="wf-nav__title">Messages</div>
          <div className="wf-folder wf-folder--on">Inbox 0</div>
          <div className="wf-folder">Unread</div>
        </nav>
        <main className="wf-main" style={{ alignItems: "center", justifyContent: "center", gap: 10 }}>
          <div className="wf-name">No buyers yet</div>
          <div className="wf-mute" style={{ maxWidth: 380, textAlign: "center" }}>
            Every conversation starts with a purchase. Pick a custom listing and fill in what the buyer
            would at checkout. The test app takes the order in straight away.
          </div>
          <button type="button" className="wf-btn wf-btn--primary" data-goto={go("buy")}>New buyer purchase</button>
        </main>
      </div>
    </Page>
  );
}
