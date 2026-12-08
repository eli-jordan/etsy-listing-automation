import { AskingCard as WhatWasThis } from "../../../src/pages/orders/MessageKind";
import { ANA, ANA_SHIRT, ANA_TIMELINE } from "./_fixtures";
import { ItemPanel, MessageSteps, OrderTop, Shell, Timeline } from "./_parts";

export const meta = {
  title: "Regular order · what was this message?",
  viewport: "laptop",
  description:
    "A message the seller sent that neither the classifier nor three T3 Code turns could place: the Next card quotes it and asks what it was.",
};

const ASKING = {
  message_id: "s1",
  text: "Hope the parcel turned up safely, let me know how the shirt feels!",
  kinds: [
    { kind: "delivered", label: "Check-in" },
    { kind: "review-request", label: "Review request" },
    { kind: "own_words", label: "Your own words" },
  ],
};

/** The promoted card with fixture data; tagging does nothing on the canvas. */
export function AskingCard() {
  return <WhatWasThis asking={ASKING} receipt={ANA.receipt} onTagged={() => undefined} />;
}

export default function Frame() {
  return (
    <Shell>
      <div className="ox-page">
        <OrderTop
          receipt={ANA.receipt}
          tone="accent"
          label="What was this message?"
          facts={["Ana", "Vintage Bigfoot Tee", "Blue Jean", "L", "ordered Nov 21"]}
          steps={null}
        />
        <div className="ox-grid">
          <div className="ox-left">
            <ItemPanel
              shirt={ANA_SHIRT}
              title="Vintage Bigfoot Tee, Retro Camping Shirt"
              variant="Blue Jean · L"
              price="$26.99"
              parcel={{ carrier: "UPS", number: "1Z999AA10123456784", shipped: "Nov 25" }}
              delivered="Dec 1"
            />
          </div>
          <aside className="ox-tl-panel" aria-label="Next step and timeline">
            <AskingCard />
            <MessageSteps row={ANA} />
            <Timeline items={ANA_TIMELINE} />
          </aside>
        </div>
      </div>
    </Shell>
  );
}
