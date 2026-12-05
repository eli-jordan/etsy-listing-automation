import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { LUIS, LUIS_DESIGN, LUIS_PHOTO, LUIS_TIMELINE } from "./_fixtures";
import { FollowUpNext, MessageSteps, OrderTop, Shell, Timeline } from "./_parts";

export const meta = {
  title: "Custom order · shipped, follow-ups take over",
  viewport: "laptop",
  description:
    "A custom order once it ships: the proof steps are done, and the follow-up card takes the Next card's place with the shipped note ready to send.",
};

const STAGES = ["Photo", "Proof", "Buyer approval", "Printing", "Shipped"];

function Stepper() {
  return (
    <ol className="ox-steps" aria-label="Order progress">
      {STAGES.map((name) => (
        <li key={name} className="ox-step ox-step--done">
          <span className="ox-step__dot" aria-hidden="true">
            <CheckIcon weight="bold" size={10} />
          </span>
          <span className="ox-step__name">{name}</span>
        </li>
      ))}
    </ol>
  );
}

export default function Frame() {
  return (
    <Shell>
      <div className="ox-page">
        <OrderTop
          receipt={LUIS.receipt}
          tone="accent"
          label="Send shipped note"
          facts={["Luis", "Metal Pet Portrait Tee", "White", "XL", "ship by Dec 4"]}
          steps={<Stepper />}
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
                    <strong>Candidate A</strong> · GPT Image 2{" "}
                    <span className="tag tag-accent-2">Approved</span>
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
