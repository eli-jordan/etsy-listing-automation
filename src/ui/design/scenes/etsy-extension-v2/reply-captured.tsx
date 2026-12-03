import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { marco, marcoThread } from "./_fixtures";
import { rememberOrder } from "../custom-orders-v8/_parts";
import { AssistPanel, BrowserChrome, EtsyPage, OrderLine, OrderProvider } from "./_parts";

export const meta = {
  title: "Etsy conversation · reply captured · v2",
  viewport: "laptop",
  description: "Marco replied to his proof; the panel shows the captured reply and how the app classified it.",
};

export default function Frame() {
  return (
    <OrderProvider value={marco}>
    <BrowserChrome>
      <EtsyPage groups={marcoThread}>
        <AssistPanel>
          <OrderLine state="Buyer asked for changes" tone="accent" />
          <div className="sa-result sa-result--row" role="status">
            <CheckCircleIcon size={18} weight="fill" />
            <strong>Reply captured · sent to the app</strong>
          </div>
          <div>
            <div className="sa-class">
              <span className="sa-label" style={{ margin: 0 }}>
                The app read it as
              </span>
              <span className="tag tag-accent">Changes requested</span>
            </div>
            <blockquote className="sa-quote" style={{ marginTop: "var(--space-2)" }}>
              “Can her eyes be greener like the photo?”
              <cite>{marco.buyer} · 11:02 AM</cite>
            </blockquote>
          </div>
          <div className="sa-next">
            <span className="sa-steps" aria-hidden="true">
              <span className="is-on" />
              <span />
            </span>
            <span>
              Next: <strong>revision 1 of 2</strong>, for you to review
            </span>
          </div>
          <div className="sa-actions">
            <button type="button" className="btn btn-primary" data-goto="custom-orders-v8/order" onClick={() => rememberOrder(marco.receipt)}>
              Open order in app
              <ArrowSquareOutIcon size={16} />
            </button>
          </div>
          <div className="sa-fix">
            Read it wrong?
            <button type="button" className="btn btn-ghost">
              Mark as approval
            </button>
            <span aria-hidden="true">·</span>
            <button type="button" className="btn btn-ghost">
              Mark as question
            </button>
          </div>
        </AssistPanel>
      </EtsyPage>
    </BrowserChrome>
    </OrderProvider>
  );
}
