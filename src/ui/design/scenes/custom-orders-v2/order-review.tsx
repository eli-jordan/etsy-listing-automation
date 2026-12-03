import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { PuzzlePieceIcon } from "@phosphor-icons/react/dist/csr/PuzzlePiece";
import { useState } from "react";
import { Shell } from "./_Shell";
import { byReceipt, refs } from "./_fixtures";
import { BuyerCard, ProofMockup, StateTag, go } from "./_parts";
import "./_review.css";

export const meta = {
  title: "Order · pick a proof · v2",
  viewport: "laptop",
  description:
    "A new custom order: the buyer's photo and text beside two generated candidates with checks, and the proof (design, mockup, message) ready to send.",
};

const order = byReceipt("4271093384");
const HINT: Record<string, string> = {
  "GPT Image 2": "Closer likeness: ears, brindle, eye colour",
  "Nano Banana 2.1": "Closer to the western reference style",
};

const MESSAGE = `Hi Hannah! Thank you so much for your order. Here is the first proof of Biscuit as a western portrait: the design on its own, and on your Ivory shirt.

If you love it, just reply "approved" and I'll send it to print. If you'd like anything changed, tell me what and I'll update it. Two rounds of changes are included.

Thanks again,
Naturally Inked Studio`;

function Revisions({ used }: { used: number }) {
  return (
    <span className="cr-revisions">
      <span className="cr-revisions__pips" aria-hidden="true">
        {[0, 1].map((i) => (
          <span key={i} className={i < used ? "cr-revisions__pip cr-revisions__pip--used" : "cr-revisions__pip"} />
        ))}
      </span>
      Revisions used {used} of 2
    </span>
  );
}

/** Play mode: pick either candidate (the proof follows), regenerate one, or open the notes editor. */
function useRegenerating() {
  const [busy, setBusy] = useState<string[]>([]);
  const start = (ids: string[]) => {
    setBusy(ids);
    window.setTimeout(() => setBusy([]), 1800);
  };
  return [busy, start] as const;
}

export default function OrderReview() {
  const [pickedId, setPickedId] = useState(order.candidates[0].id);
  const [busy, regenerate] = useRegenerating();
  const [editing, setEditing] = useState(false);
  const picked = order.candidates.find((c) => c.id === pickedId)!;
  const total = "$0.08";
  return (
    <Shell>
      <div className="cr-page">
        <button type="button" className="back-crumb cr-back" data-goto={go("orders")}>
          <ArrowLeftIcon aria-hidden="true" />
          Orders
        </button>

        <div className="page-head cr-head">
          <h1 className="page-head__title co-num">Order #{order.receipt}</h1>
          <StateTag state={order.state} />
          <span className="page-head__meta">
            {order.buyer} · {order.listing} · placed {order.placed} · ship by {order.shipBy}
          </span>
          <div className="page-head__actions">
            <button type="button" className="btn btn-ghost" data-goto="etsy-extension/proof-ready">
              <ArrowSquareOutIcon aria-hidden="true" />
              Open on Etsy
            </button>
          </div>
        </div>

        <div className="co-order">
          <div>
            <BuyerCard order={order} />
            <section className="co-panel">
              <h2 className="co-panel__title">Style</h2>
              <div className="cr-style" data-goto={go("custom-listing")} style={{ cursor: "pointer" }} title="Open the listing's custom design setup">
                <img src={refs.western} alt="Western style reference" />
                <p>
                  <strong>Western</strong>
                  <br />
                  <span className="co-muted co-small">Reference without lettering · prompt v3 · 2 candidate models</span>
                </p>
              </div>
            </section>
          </div>

          <div>
            <section className="co-panel">
              <div className="cr-panel-head">
                <h2 className="co-panel__title">Candidates</h2>
                <span className="cr-panel-head__meta">2 of 2 ready · {total} · 71 s</span>
              </div>

              <div className="co-candidates" role="radiogroup" aria-label="Candidates">
                {order.candidates.map((c) => {
                  const isPicked = c.id === picked.id;
                  const isBusy = busy.includes(c.id);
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
                        <img src={c.image} alt={`${c.model} design of ${order.pet}`} style={isBusy ? { opacity: 0.25 } : undefined} />
                        {isBusy && (
                          <span className="co-state co-state--busy cr-cand__busy">
                            <span className="co-state__dot" aria-hidden="true" />
                            Regenerating…
                          </span>
                        )}
                      </div>
                      <div className="co-candidate__meta">
                        <span className="cr-cand__name">{c.model}</span>
                        <span className="co-muted co-num">
                          {c.provider} · {c.seconds} s · {c.cost}
                        </span>
                      </div>
                      <p className="cr-cand__hint">{HINT[c.model]}</p>
                      <div className="cr-cand__actions">
                        <button
                          type="button"
                          className="btn btn-ghost"
                          onClick={(e) => {
                            e.stopPropagation();
                            regenerate([c.id]);
                          }}
                        >
                          <ArrowsClockwiseIcon aria-hidden="true" />
                          Regenerate
                        </button>
                        {isPicked ? (
                          <span className="cr-cand__picked-note">In the proof</span>
                        ) : (
                          <button type="button" className="btn btn-secondary" onClick={() => setPickedId(c.id)}>
                            Pick this one
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="cr-checks">
                <div className="cr-checks__head">
                  <h3 className="cr-checks__title">Checks on {picked.model}</h3>
                  <span className="tag tag-accent-2">4 of 4 passed</span>
                </div>
                <ul className="co-checks">
                  <li className="co-check--ok">
                    <CheckCircleIcon weight="fill" size={16} aria-hidden="true" />
                    <span>
                      No name requested, and <strong>no stray text</strong> found
                    </span>
                  </li>
                  <li className="co-check--ok">
                    <CheckCircleIcon weight="fill" size={16} aria-hidden="true" />
                    <span>No lettering copied from the style reference</span>
                  </li>
                  <li className="co-check--ok">
                    <CheckCircleIcon weight="fill" size={16} aria-hidden="true" />
                    <span>Cutout clean, no magenta left</span>
                  </li>
                  <li className="co-check--ok">
                    <CheckCircleIcon weight="fill" size={16} aria-hidden="true" />
                    <span>Fits the print area with room to spare</span>
                  </li>
                </ul>
              </div>
            </section>

            <section className="co-panel">
              <div className="cr-panel-head">
                <h2 className="co-panel__title">Proof</h2>
                <Revisions used={order.revisions} />
              </div>

              <div className="co-proof">
                <figure className="cr-proof-figure">
                  <div className="cr-proof-design">
                    <img src={picked.image} alt="Proof design preview" />
                  </div>
                  <figcaption>Design · low-res preview, 1024 px</figcaption>
                </figure>
                <figure className="cr-proof-figure">
                  <ProofMockup shirt={order.shirt} design={picked.image} />
                  <figcaption>Mockup on {order.variant}, the shirt Hannah ordered</figcaption>
                </figure>
              </div>

              <div className="field cr-message">
                <label htmlFor="proof-message">Message to {order.buyer}</label>
                <textarea id="proof-message" defaultValue={MESSAGE} rows={9} />
              </div>
              <div className="cr-message__foot">
                <span>Drafted from the shop's proof template · edit before sending</span>
                <span className="co-num">{MESSAGE.length} characters</span>
              </div>

              <div className="cr-send">
                <div className="co-actions">
                  <button type="button" className="btn btn-primary" data-goto="etsy-extension/proof-ready">
                    <PaperPlaneTiltIcon aria-hidden="true" />
                    Send with Etsy extension
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => regenerate(order.candidates.map((c) => c.id))}
                  >
                    <ArrowsClockwiseIcon aria-hidden="true" />
                    Regenerate both
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost cr-ghost-right"
                    aria-expanded={editing}
                    onClick={() => setEditing(!editing)}
                  >
                    <PencilSimpleIcon aria-hidden="true" />
                    Edit pick with notes
                  </button>
                </div>
                {editing && (
                  <div className="cr-edit">
                    <div className="field">
                      <label htmlFor="pick-notes">What should change in the {picked.model} design?</label>
                      <textarea id="pick-notes" rows={3} placeholder="e.g. make the bandana blue, lighten the ears" />
                    </div>
                    <button type="button" className="btn btn-secondary" onClick={() => { setEditing(false); regenerate([picked.id]); }}>
                      Edit with these notes
                    </button>
                  </div>
                )}
                <p className="cr-send__note">
                  <PuzzlePieceIcon size={16} aria-hidden="true" />
                  <span>
                    Opens Hannah's conversation on Etsy in Chrome. The extension attaches both images and fills in this
                    message; you press Send on Etsy.
                  </span>
                </p>
              </div>
            </section>
          </div>
        </div>
      </div>
    </Shell>
  );
}
