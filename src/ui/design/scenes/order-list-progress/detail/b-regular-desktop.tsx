import { MEAGAN, MEAGAN_SHIRT, MEAGAN_TIMELINE } from "../../orders-follow-ups/_fixtures";
import { FollowUpNext, ItemPanel, MessageSteps, OrderTop, Shell, Timeline } from "../../orders-follow-ups/_parts";
import { PROGRESS_ROWS } from "../_fixtures";
import { DetailChain } from "../_parts";

export const meta = {
  title: "Order page · regular · B chain",
  viewport: "laptop",
  description: "A regular order's page with B's icon chain: Ordered → Review, Shipped current while the shipped note is due.",
};

const row = PROGRESS_ROWS.find((r) => r.receipt === MEAGAN.receipt)!;

export default function Frame() {
  return (
    <Shell>
      <div className="ox-page">
        <OrderTop
          receipt={MEAGAN.receipt}
          tone="accent"
          label={MEAGAN.label}
          facts={["Meagan", "Accountant Christmas Shirt", "Crimson", "M"]}
          steps={<DetailChain row={row} />}
        />
        <div className="ox-grid">
          <div className="ox-left">
            <ItemPanel
              shirt={MEAGAN_SHIRT}
              title="Accountant Christmas Shirt"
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
