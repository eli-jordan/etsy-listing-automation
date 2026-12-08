import { LUIS, LUIS_DESIGN, LUIS_TIMELINE } from "../../orders-follow-ups/_fixtures";
import { FollowUpNext, MessageSteps, OrderTop, Shell, Timeline } from "../../orders-follow-ups/_parts";
import { PROGRESS_ROWS } from "../_fixtures";
import { DetailChain } from "../_parts";

export const meta = {
  title: "Order page · phone · B chain",
  viewport: "mobile",
  description: "The custom order page on a phone: B's icon chain fills the width (no names under the nodes) with “Step 5 of 8 · Shipped” under it.",
};

const row = PROGRESS_ROWS.find((r) => r.receipt === LUIS.receipt)!;

export default function Frame({ tipAt }: { tipAt?: number }) {
  return (
    <Shell phone>
      <div className="ox-page ox-page--phone">
        <OrderTop receipt={LUIS.receipt} tone="accent" label="Send shipped note" facts={["Luis", "White · XL"]} steps={<DetailChain row={row} phone tipAt={tipAt} />} />
        <div className="ox-column">
          <FollowUpNext row={LUIS} phone />
          <MessageSteps row={LUIS} />
          <section className="ox-stage" aria-label="Design">
            <figure className="ox-stage__fig">
              <div className="ox-stage__art">
                <img src={LUIS_DESIGN} alt="Candidate A" />
              </div>
              <figcaption>
                <strong>Candidate A</strong> <span className="tag tag-accent-2">Approved</span>
              </figcaption>
            </figure>
          </section>
          <Timeline items={LUIS_TIMELINE} />
        </div>
      </div>
    </Shell>
  );
}
