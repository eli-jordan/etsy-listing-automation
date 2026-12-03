import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { PaperclipIcon } from "@phosphor-icons/react/dist/csr/Paperclip";
import { attachments, proofText } from "./_fixtures";
import { AssistPanel, BrowserChrome, EtsyPage, OrderLine, ProofImage, go } from "./_parts";

export const meta = {
  title: "Etsy conversation · proof ready · v1",
  viewport: "laptop",
  description: "The assist panel on an Etsy conversation for a custom order whose proof is ready to insert.",
};

export default function Frame() {
  return (
    <BrowserChrome>
      <EtsyPage>
        <AssistPanel
          foot={
            <>
              <span>Last captured 2 min ago ·</span> <span>nothing is sent until you press Send</span>
            </>
          }
        >
          <OrderLine state="Pick made, proof ready" tone="accent" />
          <div>
            <div className="sa-label">
              <span>Attaches 2 images</span>
              <a data-goto="custom-orders-v1/order-review">Change in app</a>
            </div>
            <div className="sa-attach">
              {attachments.map((a) => (
                <figure key={a.name}>
                  <ProofImage kind={a.kind} />
                  <figcaption>{a.name}</figcaption>
                </figure>
              ))}
            </div>
          </div>
          <div>
            <div className="sa-label">
              <span>Fills the reply</span>
            </div>
            <p className="sa-msg">
              <span>{proofText}</span>
            </p>
          </div>
          <div className="sa-actions">
            <button type="button" className="btn btn-primary" data-goto={go("proof-inserted")}>
              <PaperclipIcon size={16} weight="bold" />
              Insert proof
            </button>
            <button type="button" className="btn btn-secondary">
              <ArrowsClockwiseIcon size={16} />
              Capture thread
            </button>
          </div>
        </AssistPanel>
      </EtsyPage>
    </BrowserChrome>
  );
}
