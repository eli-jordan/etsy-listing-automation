import "../../../src/phone/index.css";
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { LaptopIcon } from "@phosphor-icons/react/dist/csr/Laptop";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { useState } from "react";
import { Shell } from "./_Shell";
import { byReceipt } from "./_fixtures";
import { ProofMockup, StateTag, go } from "./_parts";
import "./_review.css";

export const meta = {
  title: "Order · pick a proof · phone · v2",
  viewport: "mobile",
  description:
    "The same new order on a phone: buyer facts, two candidates with the pick, checks in one line, proof and message; sending finishes on the laptop.",
};

const order = byReceipt("4271093384");

const MESSAGE = `Hi Hannah! Thank you so much for your order. Here is the first proof of Biscuit as a western portrait: the design on its own, and on your Ivory shirt.

If you love it, just reply "approved" and I'll send it to print. If you'd like anything changed, tell me what and I'll update it. Two rounds of changes are included.

Thanks again,
Naturally Inked Studio`;

export default function OrderReviewPhone() {
  const [pickedId, setPickedId] = useState(order.candidates[0].id);
  const [checksOpen, setChecksOpen] = useState(false);
  const picked = order.candidates.find((c) => c.id === pickedId)!;
  return (
    <Shell phone>
      <div className="cr-page cr-phone">
        <button type="button" className="back-crumb cr-back" data-goto={go("orders-phone")}>
          <ArrowLeftIcon aria-hidden="true" />
          Orders
        </button>

        <div className="cr-phone-head">
          <h1 className="page-head__title co-num">Order #{order.receipt}</h1>
          <StateTag state={order.state} />
          <span className="page-head__meta">
            {order.buyer} · {order.listing} · placed {order.placed}
          </span>
        </div>

        <div className="cr-buyer-row">
          <img src={order.photo} alt={`Buyer's photo: ${order.pet}`} />
          <dl className="co-facts">
            <dt>Name</dt>
            <dd>{order.text ? <strong>{order.text}</strong> : <span className="co-muted">None given</span>}</dd>
            <dt>Shirt</dt>
            <dd>{order.variant}</dd>
            <dt>Ship by</dt>
            <dd>{order.shipBy}</dd>
            <dt>Style</dt>
            <dd>{order.style}</dd>
          </dl>
        </div>

        <section className="cr-phone-section">
          <div className="cr-phone-section__head">
            <h2 className="cr-phone-section__title">Candidates</h2>
            <span className="cr-panel-head__meta">2 of 2 ready · $0.08</span>
          </div>
          <div className="co-candidates cr-phone-cands" role="radiogroup" aria-label="Candidates">
            {order.candidates.map((c) => {
              const isPicked = c.id === picked.id;
              return (
                <div
                  key={c.id}
                  className={isPicked ? "co-candidate co-candidate--picked" : "co-candidate"}
                  role="radio"
                  aria-checked={isPicked}
                  tabIndex={0}
                  onClick={() => setPickedId(c.id)}
                >
                  {isPicked && (
                    <span className="co-candidate__pick">
                      <CheckCircleIcon weight="fill" aria-hidden="true" />
                      Picked
                    </span>
                  )}
                  <div className="co-candidate__art">
                    <img src={c.image} alt={`${c.model} design of ${order.pet}`} />
                  </div>
                  <span>
                    <span className="cr-cand__name">{c.model}</span>
                    <br />
                    <span className="cr-cand__sub">
                      {c.seconds} s · {c.cost}
                    </span>
                  </span>
                  <button type="button" className="btn btn-ghost">
                    <ArrowsClockwiseIcon aria-hidden="true" />
                    Regenerate
                  </button>
                </div>
              );
            })}
          </div>
          <button type="button" className="cr-checks-line" aria-expanded={checksOpen} onClick={() => setChecksOpen(!checksOpen)}>
            <CheckCircleIcon weight="fill" size={18} aria-hidden="true" />
            <span>
              <strong>4 of 4 checks passed</strong> · no stray text
            </span>
            <CaretRightIcon size={16} aria-hidden="true" style={checksOpen ? { transform: "rotate(90deg)" } : undefined} />
          </button>
          {checksOpen && (
            <ul className="co-checks" style={{ margin: "var(--space-2) 0 0 var(--space-1)" }}>
              {[
                "No name requested, and no stray text found",
                "No lettering copied from the style reference",
                "Cutout clean, no magenta left",
                "Fits the print area with room to spare",
              ].map((t) => (
                <li key={t} className="co-check--ok">
                  <CheckCircleIcon weight="fill" size={16} aria-hidden="true" />
                  <span>{t}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="cr-phone-section">
          <div className="cr-phone-section__head">
            <h2 className="cr-phone-section__title">Proof</h2>
            <span className="cr-revisions">Revisions 0 of 2</span>
          </div>
          <div className="cr-phone-proof">
            <figure className="cr-proof-figure">
              <ProofMockup shirt={order.shirt} design={picked.image} />
              <figcaption>On {order.variant}, as ordered</figcaption>
            </figure>
            <figure className="cr-proof-figure">
              <div className="cr-proof-design">
                <img src={picked.image} alt="Proof design preview" />
              </div>
              <figcaption>Design, 1024 px</figcaption>
            </figure>
          </div>
          <div className="field cr-message">
            <label htmlFor="proof-message-phone">Message to {order.buyer}</label>
            <textarea id="proof-message-phone" defaultValue={MESSAGE} rows={10} />
          </div>
        </section>

        <div className="cr-phone-spacer" aria-hidden="true" />

        <div className="cr-sticky">
          <button type="button" className="btn btn-primary">
            <PaperPlaneTiltIcon aria-hidden="true" />
            Send with Etsy extension
          </button>
          <p className="cr-sticky__note">
            <LaptopIcon size={14} aria-hidden="true" />
            Finish on your laptop: the extension runs in Chrome
          </p>
        </div>
      </div>
    </Shell>
  );
}
