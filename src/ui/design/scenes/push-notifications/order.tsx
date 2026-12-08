import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { PhoneSteps } from "../../../src/pages/orders/OrderHead";
import { OrderStatusTag } from "../../../src/pages/orders/OrderStatusTag";
import { NEEDS_YOU } from "./_fixtures";
import { PhoneApp } from "./_parts";

export const meta = {
  title: "One order opens its page",
  viewport: "mobile",
  description: "A push about one order opens that order. The push said only who and what; the question itself is here.",
};

const SARAH = NEEDS_YOU[0]!;

export default function Frame() {
  return (
    <div className="pn-frame">
      <PhoneApp active="orders">
        <div className="ox-page ox-page--phone">
          <div className="ox-top">
            <div className="ox-headrow">
              <span className="back-crumb" data-goto="push-notifications/orders">
                <ArrowLeftIcon aria-hidden="true" />
                Orders
              </span>
              <div className="page-head ox-head">
                <h1 className="page-head__title co-num">#{SARAH.receipt}</h1>
                <OrderStatusTag tone={SARAH.tone} label={SARAH.label} />
                <span className="page-head__meta">{`${SARAH.buyer} · ${SARAH.item}`}</span>
              </div>
            </div>
            <PhoneSteps
              stages={[
                { name: "Photo", state: "done" },
                { name: "Design", state: "done" },
                { name: "Proof", state: "warn" },
                { name: "Print", state: "todo" },
                { name: "Ship", state: "todo" },
              ]}
            />
          </div>
          <div className="ox-column">
            <section className="ox-next" aria-label="Next step">
              <div>
                <span className="ox-next__eyebrow">Next</span>
                <h2 className="ox-next__title">Answer Sarah's question</h2>
              </div>
              <p className="pn-question">
                Love it! Could her collar be red instead of blue? That's the one she wears every day.
              </p>
              <div className="ox-next__actions">
                <button type="button" className="btn btn-primary">
                  <ArrowSquareOutIcon aria-hidden="true" />
                  Reply in Etsy
                </button>
                <button type="button" className="btn btn-secondary" data-goto="push-notifications/orders">
                  <CheckIcon aria-hidden="true" />
                  Answered
                </button>
              </div>
            </section>
          </div>
        </div>
      </PhoneApp>
    </div>
  );
}
