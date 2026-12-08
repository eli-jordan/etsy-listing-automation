import { LUIS, LUIS_DESIGN, LUIS_PHOTO, LUIS_TIMELINE } from "../../orders-follow-ups/_fixtures";
import { FollowUpNext, MessageSteps, OrderTop, Shell, Timeline } from "../../orders-follow-ups/_parts";
import { PROGRESS_ROWS } from "../_fixtures";
import { DetailChain } from "../_parts";

export const meta = {
  title: "Order page · custom · B chain",
  viewport: "laptop",
  description: "The custom order page with B's icon chain in place of the numbered stepper: all eight stages, Shipped current, follow-up stages still ahead.",
};

const row = PROGRESS_ROWS.find((r) => r.receipt === LUIS.receipt)!;

export default function Frame({ tipAt }: { tipAt?: number }) {
  return (
    <Shell>
      <div className="ox-page">
        <OrderTop
          receipt={LUIS.receipt}
          tone="accent"
          label="Send shipped note"
          facts={["Luis", "Metal Pet Portrait Tee", "White", "XL", "ship by Dec 4"]}
          steps={<DetailChain row={row} tipAt={tipAt} />}
        />
        <div className="ox-grid">
          <div className="ox-left">
            <section className="ox-stage" aria-label="Design">
              <div className="ox-stage__pair">
                <figure className="ox-stage__fig">
                  <div className="ox-stage__art">
                    <img src={LUIS_DESIGN} alt="Candidate A" />
                  </div>
                  <figcaption>
                    <strong>Candidate A</strong> · GPT Image 2 <span className="tag tag-accent-2">Approved</span>
                  </figcaption>
                </figure>
                <figure className="ox-stage__fig">
                  <div className="ox-stage__art">
                    <img src={LUIS_PHOTO} alt="The buyer's photo" />
                  </div>
                  <figcaption>Luis's photo of Pepper</figcaption>
                </figure>
              </div>
            </section>
          </div>
          <aside className="ox-tl-panel" aria-label="Next step and timeline">
            <FollowUpNext row={LUIS} />
            <MessageSteps row={LUIS} />
            <Timeline items={LUIS_TIMELINE} />
          </aside>
        </div>
      </div>
    </Shell>
  );
}
