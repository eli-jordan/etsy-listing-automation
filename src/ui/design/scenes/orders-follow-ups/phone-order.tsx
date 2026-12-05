import { MEAGAN, MEAGAN_SHIRT, MEAGAN_TIMELINE } from "./_fixtures";
import { FollowUpNext, ItemPanel, MessageSteps, OrderTop, Shell, Timeline } from "./_parts";

export const meta = {
  title: "Regular order · phone",
  viewport: "mobile",
  description:
    "The shipped note on a phone: Copy & open in Etsy copies the message and opens the conversation in the Sell on Etsy app; Mark as sent once it's sent.",
};

export default function Frame() {
  return (
    <Shell phone>
      <div className="ox-page ox-page--phone">
        <OrderTop
          receipt={MEAGAN.receipt}
          tone="accent"
          label={MEAGAN.label}
          facts={["Meagan", "Crimson · M"]}
          steps={null}
        />
        <div className="ox-column">
          <FollowUpNext row={MEAGAN} phone />
          <MessageSteps row={MEAGAN} />
          <ItemPanel
            shirt={MEAGAN_SHIRT}
            title="Accountant Christmas Shirt"
            variant="Crimson · M"
            price="$24.99"
            parcel={{ carrier: "UPS", number: "1Z999AA10123456784", shipped: "Today" }}
          />
          <Timeline items={MEAGAN_TIMELINE} />
        </div>
      </div>
    </Shell>
  );
}
