import { ANA, ANA_SHIRT, ANA_TIMELINE } from "./_fixtures";
import { ItemPanel, MessageSteps, OrderTop, Shell, Timeline } from "./_parts";

export const meta = {
  title: "Regular order · what was this message?",
  viewport: "laptop",
  description:
    "A message the seller sent that neither the classifier nor three T3 Code turns could place: the Next card quotes it and asks what it was.",
};

const SAID = "Hope the parcel turned up safely, let me know how the shirt feels!";
const KINDS = ["Check-in", "Review request"];

export function AskingCard() {
  return (
    <section className="ox-next" aria-label="What was this message?">
      <div>
        <span className="ox-next__eyebrow">Next</span>
        <h2 className="ox-next__title">What was this message?</h2>
      </div>
      <figure className="fu-quote">
        <blockquote>“{SAID}”</blockquote>
        <figcaption className="co-small co-muted">
          You sent this on Etsy and the app couldn't tell which message it was. The order moves on
          as the one you pick.
        </figcaption>
      </figure>
      <div className="ox-next__actions">
        {KINDS.map((kind) => (
          <button key={kind} type="button" className="btn btn-secondary">
            {kind}
          </button>
        ))}
        <button type="button" className="btn btn-ghost">
          My own words
        </button>
      </div>
    </section>
  );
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
