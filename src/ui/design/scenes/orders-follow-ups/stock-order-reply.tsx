import { ANA, ANA_SHIRT, ANA_TIMELINE } from "./_fixtures";
import { FollowUpNext, ItemPanel, MessageSteps, OrderTop, Shell, Timeline } from "./_parts";

export const meta = {
  title: "Regular order · unhappy reply",
  viewport: "laptop",
  description:
    "A regular order whose buyer answered the check-in unhappily: the order closes with no review request; the seller can say they're happy after all.",
};

export default function Frame() {
  return (
    <Shell>
      <div className="ox-page">
        <OrderTop
          receipt={ANA.receipt}
          tone="neutral"
          label="Closed"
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
            <FollowUpNext row={ANA} />
            <MessageSteps row={ANA} />
            <Timeline items={ANA_TIMELINE} />
          </aside>
        </div>
      </div>
    </Shell>
  );
}
