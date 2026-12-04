import { CONVOS } from "./_fixtures";
import { Nav, Page, go } from "./_parts";

export const meta = {
  title: "Inbox",
  viewport: "laptop",
  description: "Wireframe. The fake Etsy inbox: one row per fake buyer, unread when the buyer sent last, plus simulator controls in the dashed bar.",
};

export default function Frame() {
  return (
    <Page path="/simulator/messages">
      <div className="wf-etsy wf-etsy--two">
        <Nav />
        <main className="wf-main">
          <div className="wf-main__head">
            <span className="wf-name">Inbox</span>
            <span className="wf-mute wf-small">Etsy-shaped rows (convo-card links) so the extension's inbox reading and hourly check run against them</span>
          </div>
          {CONVOS.map((c) => (
            <div
              key={c.id}
              className={c.unread ? "wf-row wf-row--unread" : "wf-row"}
              data-goto={go(c.id === "maya" ? "seller" : "seller")}
            >
              <span className="wf-avatar">{c.initial}</span>
              <span>{c.buyer}</span>
              <span className="wf-excerpt">{c.excerpt}</span>
              <span className="wf-tag">{c.status}</span>
              <span className="wf-mute wf-small" style={{ display: "flex", gap: 8, alignItems: "center" }}>
                {c.time} <span className="wf-row__dot" />
              </span>
            </div>
          ))}
        </main>
      </div>
    </Page>
  );
}
