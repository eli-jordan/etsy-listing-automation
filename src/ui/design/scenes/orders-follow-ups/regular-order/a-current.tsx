import { MARCO, MARCO_ITEM, MARCO_JOURNEY } from "../_fixtures";
import { FollowUpNext, ItemPanel, MessageSteps, OrderTop, Shell, Timeline } from "../_parts";

export const meta = {
  title: "Regular order · A · current",
  viewport: "laptop",
  description:
    "The regular order page as built: item and parcel on the left, the Next card, the three messages and the timeline stacked on the right.",
};

export default function Frame() {
  return (
    <Shell>
      <div className="ox-page">
        <OrderTop
          receipt={MARCO.receipt}
          tone="accent"
          label={MARCO.label}
          facts={["Marco", "Cat Mom Shirt", "Ivory · S"]}
          steps={null}
        />
        <div className="ox-grid">
          <div className="ox-left">
            <ItemPanel
              shirt={MARCO_ITEM.shirt}
              title={MARCO_ITEM.title}
              variant={MARCO_ITEM.variant}
              price={MARCO_ITEM.price}
              parcel={{ carrier: "UPS", number: MARCO_ITEM.tracking, shipped: "26 Nov" }}
              delivered="2 Dec"
            />
          </div>
          <aside className="ox-tl-panel" aria-label="Next step and timeline">
            <FollowUpNext row={MARCO} />
            <MessageSteps row={MARCO} />
            <Timeline items={[...MARCO_JOURNEY].reverse().map((s) => ({ at: s.at, who: s.who, title: s.title, detail: s.detail }))} />
          </aside>
        </div>
      </div>
    </Shell>
  );
}
