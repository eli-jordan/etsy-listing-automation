import { AskingCard } from "./asking-message";
import { ANA, ANA_SHIRT, ANA_TIMELINE } from "./_fixtures";
import { ItemPanel, OrderTop, Shell, Timeline } from "./_parts";

export const meta = {
  title: "What was this message? · phone",
  viewport: "mobile",
  description:
    "The same question on a phone: the quoted words, then one full-width button per message it could be and My own words.",
};

export default function Frame() {
  return (
    <Shell phone>
      <div className="ox-page ox-page--phone">
        <OrderTop
          receipt={ANA.receipt}
          tone="accent"
          label="What was this message?"
          facts={["Ana", "Blue Jean · L"]}
          steps={null}
        />
        <div className="ox-column">
          <AskingCard />
          <ItemPanel
            shirt={ANA_SHIRT}
            title="Vintage Bigfoot Tee, Retro Camping Shirt"
            variant="Blue Jean · L"
            price="$26.99"
            parcel={{ carrier: "UPS", number: "1Z999AA10123456784", shipped: "Nov 25" }}
            delivered="Dec 1"
          />
          <Timeline items={ANA_TIMELINE} />
        </div>
      </div>
    </Shell>
  );
}
