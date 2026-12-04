import { ORDER } from "./_fixtures";
import { Page, go } from "./_parts";

export const meta = {
  title: "Orders page hand-off",
  viewport: "laptop",
  description: "Wireframe. Where the test app's Send buttons land in simulator mode; like Etsy's sold-orders page, the extension hands off to the conversation.",
};

export default function Frame() {
  return (
    <Page path={`/simulator/your/orders/sold?order_id=${ORDER.receipt}#studio-assist=revised-proof`}>
      <div className="wf-etsy wf-etsy--two">
        <nav className="wf-nav">
          <div className="wf-nav__title">Orders</div>
          <div className="wf-folder wf-folder--on">New 3</div>
          <div className="wf-folder">Completed</div>
        </nav>
        <main className="wf-main">
          <div className="wf-banner">
            <b>Studio assist</b> · Opening Maya R.'s conversation to insert revised proof 2…{" "}
            <span className="wf-link" data-goto={go("seller")}>Go now</span>
          </div>
          <div className="wf-row" style={{ gridTemplateColumns: "60px 1fr auto auto" }} data-goto={go("seller")}>
            <div className="wf-box" style={{ width: 52, height: 52 }}>listing</div>
            <div>
              <b>Maya R.</b> · #{ORDER.receipt}
              <div className="wf-small">{ORDER.listing}</div>
              <div className="wf-mute wf-small">{ORDER.variant}</div>
            </div>
            <span className="wf-link">Message buyer</span>
            <span className="wf-mute wf-small">Ordered Dec 3</span>
          </div>
        </main>
      </div>
    </Page>
  );
}
