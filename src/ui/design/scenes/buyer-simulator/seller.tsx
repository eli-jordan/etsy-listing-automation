import { ConvoHead, MAYA_THREAD, Nav, Page, Sidebar, Switch, Thread, go } from "./_parts";

export const meta = {
  title: "Conversation · as seller",
  viewport: "laptop",
  description: "Wireframe. Sending as seller: Etsy's reply box, with the extension's tray and chip in it. You press Send; the extension notices it.",
};

export default function Frame() {
  return (
    <Page path="/simulator/messages/9000000003">
      <div className="wf-etsy">
        <Nav active="maya" />
        <main className="wf-main">
          <ConvoHead />
          <Thread messages={MAYA_THREAD} />
          <div className="wf-composer">
            <Switch as="seller" />
            <div className="wf-replybox">
              <div className="wf-tray">
                <div className="wf-box" style={{ width: 48, height: 48 }}>proof 2</div>
                <div className="wf-box" style={{ width: 48, height: 48 }}>mockup</div>
                <div style={{ flex: 1 }}>
                  <b>Studio assist</b> <span className="wf-mute wf-small">(the real extension's tray)</span>
                  <div className="wf-small">Proof 2 is ready · blue bandana</div>
                </div>
                <button type="button" className="wf-btn">Insert</button>
              </div>
              <div className="wf-textarea">Type your reply</div>
              <div className="wf-toolbar">
                <span className="wf-tool">photo</span>
                <span className="wf-tool">snippets</span>
                <span className="wf-ext-chip">SA · Proof 2 ready</span>
                <button type="button" className="wf-btn">Create custom order</button>
                <span className="wf-spacer" />
                <button type="button" className="wf-btn wf-btn--primary" data-goto={go("buyer")}>Send</button>
              </div>
            </div>
          </div>
        </main>
        <Sidebar status="changes_requested" deadline="edit run due today" />
      </div>
    </Page>
  );
}
