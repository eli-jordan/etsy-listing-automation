import { ConvoHead, MAYA_THREAD, Nav, Page, Sidebar, Switch, Thread, go } from "./_parts";

export const meta = {
  title: "Conversation · as buyer",
  viewport: "laptop",
  description: "Wireframe. Sending as buyer: a plain composer with text and photos; the new message lands as an unread buyer bubble for the extension to capture.",
};

const thread = [
  ...MAYA_THREAD,
  {
    from: "seller" as const,
    text: "Here's proof 2 with a blue bandana! Reply to approve it, or tell me what to change. You have 1 free revision left.",
    time: "Dec 4 · 11:05 AM",
    images: ["proof 2 design", "proof 2 mockup"],
  },
];

export default function Frame() {
  return (
    <Page path="/simulator/messages/9000000003">
      <div className="wf-etsy">
        <Nav active="maya" />
        <main className="wf-main">
          <ConvoHead />
          <Thread messages={thread} />
          <div className="wf-composer">
            <Switch as="buyer" />
            <div className="wf-replybox wf-harness" style={{ borderStyle: "dashed" }}>
              <div className="wf-textarea wf-textarea--filled">Perfect, please print it! 😍</div>
              <div className="wf-toolbar">
                <button type="button" className="wf-btn">Add photos…</button>
                <span className="wf-mute wf-small">Quick replies:</span>
                <span className="wf-link wf-small">Approve</span>
                <span className="wf-link wf-small">Ask for a change</span>
                <span className="wf-link wf-small">Ask a question</span>
                <span className="wf-spacer" />
                <button type="button" className="wf-btn wf-btn--primary" data-goto={go("inbox")}>Send as Maya</button>
              </div>
            </div>
          </div>
        </main>
        <Sidebar status="proof_sent" deadline="reminder Dec 7, 11:05 AM" />
      </div>
    </Page>
  );
}
