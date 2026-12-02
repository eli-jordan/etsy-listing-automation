import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { attachments, proofText } from "./_fixtures";
import { AssistPanel, BrowserChrome, Compose, EtsyPage, OrderLine, go } from "./_parts";

export const meta = {
  title: "Etsy conversation · proof inserted · v2",
  viewport: "laptop",
  description: "After Insert proof: images attached and message filled; the seller reviews and presses Send.",
};

export default function Frame() {
  return (
    <BrowserChrome>
      <EtsyPage compose={<Compose chips text={proofText} sendTo="custom-orders-v8/orders" />}>
        <AssistPanel foot={<>Sending stays with you. The app logs the proof as sent once it appears in this thread.</>}>
          <OrderLine state="Proof inserted, waiting for Send" tone="accent" />
          <div className="sa-result" role="status">
            <CheckCircleIcon size={20} weight="fill" />
            <div>
              <strong>Proof attached and text filled.</strong>
              Review it, then press Send on Etsy.
            </div>
          </div>
          <ul className="sa-filled">
            {attachments.map((a) => (
              <li key={a.name}>
                <CheckIcon size={14} weight="bold" />
                {a.name} uploaded
              </li>
            ))}
            <li>
              <CheckIcon size={14} weight="bold" />
              Message filled, 5 lines
            </li>
          </ul>
          <div className="sa-actions">
            <button
              type="button"
              className="btn btn-secondary"
              data-goto={go("proof-ready")}
              title="Removes both attachments and the text"
            >
              <ArrowCounterClockwiseIcon size={16} />
              Undo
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
