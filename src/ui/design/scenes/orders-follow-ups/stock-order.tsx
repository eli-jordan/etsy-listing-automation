import { MEAGAN, MEAGAN_SHIRT, MEAGAN_TIMELINE } from "./_fixtures";
import { FollowUpNext, ItemPanel, MessageSteps, OrderTop, Shell, Timeline } from "./_parts";

export const meta = {
  title: "Regular order · shipped note due",
  viewport: "laptop",
  description:
    "A regular order's page with the shipped note due: the message filled for Meagan, Send on Etsy, and the three follow-up messages under it.",
};

export default function Frame() {
  return (
    <Shell>
      <div className="ox-page">
        <OrderTop
          receipt={MEAGAN.receipt}
          tone="accent"
          label={MEAGAN.label}
          facts={["Meagan", "Accountant Christmas Shirt", "Crimson", "M", "ordered Nov 18"]}
          steps={null}
        />
        <div className="ox-grid">
          <div className="ox-left">
            <ItemPanel
              shirt={MEAGAN_SHIRT}
              title="Accountant Christmas Shirt, Funny CPA Holiday Tee"
              variant="Crimson · M"
              price="$24.99"
              parcel={{ carrier: "UPS", number: "1Z999AA10123456784", shipped: "Today" }}
            />
          </div>
          <aside className="ox-tl-panel" aria-label="Next step and timeline">
            <FollowUpNext row={MEAGAN} />
            <MessageSteps row={MEAGAN} />
            <Timeline items={MEAGAN_TIMELINE} />
          </aside>
        </div>
      </div>
    </Shell>
  );
}
