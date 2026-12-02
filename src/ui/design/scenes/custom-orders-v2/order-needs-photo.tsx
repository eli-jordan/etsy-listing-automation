import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { CoinsIcon } from "@phosphor-icons/react/dist/csr/Coins";
import { ImageSquareIcon } from "@phosphor-icons/react/dist/csr/ImageSquare";
import { MagnifyingGlassPlusIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlassPlus";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { PuzzlePieceIcon } from "@phosphor-icons/react/dist/csr/PuzzlePiece";
import { SparkleIcon } from "@phosphor-icons/react/dist/csr/Sparkle";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { XCircleIcon } from "@phosphor-icons/react/dist/csr/XCircle";
import { Shell } from "./_Shell";
import { byReceipt } from "./_fixtures";
import { StateTag, go } from "./_parts";
import "./_states.css";

export const meta = {
  title: "Order · needs a clearer photo · v2",
  viewport: "laptop",
  description:
    "The photo check found two dogs, so nothing was generated; a drafted Etsy message asks the buyer for a photo of just Maple.",
};

const order = byReceipt("4270550912");

const MESSAGE = `Hi Priya, thank you for your order! Your photo has two dogs in it, and we want to be sure we draw the right one. Could you reply with a photo of just Maple, with Maple's face clearly visible? A phone photo is perfect.

As soon as it arrives we'll start on your design and send you a proof to approve.

Thanks so much,
Naturally Inked Studio`;

/** Same column as BuyerCard, but the photo has not been cropped: the check stopped first. */
function BuyerColumn() {
  return (
    <section className="co-panel co-buyer">
      <h2 className="co-panel__title">From the buyer</h2>
      <img className="co-buyer__photo" src={order.photo} alt="Buyer's photo, uncropped" />
      <dl className="co-facts">
        <dt>Photo</dt>
        <dd>1 upload · not cropped</dd>
        <dt>Name on shirt</dt>
        <dd>
          <strong>{order.text}</strong>
        </dd>
        <dt>Shirt</dt>
        <dd>{order.variant}</dd>
        <dt>Ship by</dt>
        <dd>{order.shipBy}</dd>
      </dl>
    </section>
  );
}

export default function OrderNeedsPhoto() {
  return (
    <Shell>
      <div className="co-st">
        <div className="page-head">
          <button type="button" className="back-crumb" data-goto={go("orders")}>
            <ArrowLeftIcon aria-hidden="true" />
            Orders
          </button>
          <h1 className="page-head__title co-num">Order #{order.receipt}</h1>
          <StateTag state={order.state} />
          <span className="page-head__meta">
            {order.buyer} · {order.listing} · placed {order.placed.toLowerCase()}
          </span>
        </div>

        <div className="co-order">
          <aside>
            <BuyerColumn />
          </aside>

          <div>
            <section className="co-panel">
              <div className="co-st-alert" role="status">
                <WarningIcon weight="fill" aria-hidden="true" />
                <div>
                  <h2 className="co-st-alert__title">Two dogs in the photo: we can't tell which one is Maple</h2>
                  <p>A photo of just Maple makes a better portrait than a guess.</p>
                </div>
              </div>

              <div className="co-st-photo-check">
                <figure className="co-st-annot">
                  <img src={order.photo} alt="Buyer's photo with two dogs marked" />
                  <span className="co-st-box" style={{ left: "27%", top: "20%", width: "47%", height: "62%" }}>
                    <span className="co-st-box__tag">Dog 1</span>
                  </span>
                  <span className="co-st-box co-st-box--edge" style={{ left: "81%", top: "72%", width: "18%", height: "26%" }}>
                    <span className="co-st-box__tag">Dog 2</span>
                  </span>
                  <figcaption>
                    <MagnifyingGlassPlusIcon size={12} aria-hidden="true" style={{ display: "inline", verticalAlign: "-2px", marginRight: 4 }} />
                    What the vision check saw
                  </figcaption>
                </figure>

                <div className="co-st-checklist">
                  <ul className="co-checks">
                    <li className="co-check--ok">
                      <CheckCircleIcon size={18} weight="fill" aria-hidden="true" />
                      <span>
                        <span className="co-st-check-name">Resolution</span>
                        <span className="co-st-check-detail co-num">4032 × 3024 px, plenty for print</span>
                      </span>
                    </li>
                    <li className="co-check--fail">
                      <XCircleIcon size={18} weight="fill" aria-hidden="true" />
                      <span>
                        <span className="co-st-check-name">One subject</span>
                        <span className="co-st-check-detail">2 dogs found, the second at the right edge</span>
                      </span>
                    </li>
                    <li className="co-check--ok">
                      <CheckCircleIcon size={18} weight="fill" aria-hidden="true" />
                      <span>
                        <span className="co-st-check-name">Face visible</span>
                        <span className="co-st-check-detail">Dog 1's face is clear and in focus</span>
                      </span>
                    </li>
                  </ul>
                  <div className="co-st-spend">
                    <CoinsIcon aria-hidden="true" />
                    <span>Nothing generated, no credits spent.</span>
                  </div>
                </div>
              </div>
            </section>

            <section className="co-panel">
              <div className="co-st-panel-head">
                <h2 className="co-panel__title">Ask Priya for a clearer photo</h2>
                <span className="co-muted co-small">Drafted by the app · edit freely</span>
              </div>
              <div className="field co-st-message" style={{ margin: 0 }}>
                <textarea id="photo-message" aria-label="Etsy message to Priya" defaultValue={MESSAGE} rows={8} />
              </div>
              <div className="co-actions">
                <div className="co-st-actions-split">
                  <button type="button" className="btn btn-primary" data-goto={go("orders")}>
                    <PaperPlaneTiltIcon aria-hidden="true" />
                    Send with Etsy extension
                  </button>
                  <span className="co-muted co-small">Fills this message on Priya's conversation; you press Send.</span>
                </div>
              </div>
              <div className="co-st-fallback">
                <button type="button" className="btn btn-ghost">
                  <SparkleIcon aria-hidden="true" />
                  Generate anyway
                </button>
                <span className="co-st-warn-inline">
                  <WarningIcon weight="fill" aria-hidden="true" />
                  Draws Dog 1 and spends about $0.08 in credits, even if Dog 1 isn't Maple.
                </span>
              </div>
            </section>

            <section className="co-panel">
              <div className="co-st-panel-head">
                <h2 className="co-panel__title">Then the order resumes by itself</h2>
                <span className="co-muted co-small">Nothing to do until Priya replies</span>
              </div>
              <ol className="co-st-next">
                <li className="co-st-next__step">
                  <span className="co-st-next__icon">
                    <PuzzlePieceIcon aria-hidden="true" />
                  </span>
                  <span>
                    <span className="co-st-next__name">New photo captured</span>
                    <span className="co-st-next__who">The extension picks it up from Priya's reply</span>
                  </span>
                </li>
                <li className="co-st-next__arrow" aria-hidden="true">
                  <ArrowRightIcon size={18} />
                </li>
                <li className="co-st-next__step">
                  <span className="co-st-next__icon">
                    <ImageSquareIcon aria-hidden="true" />
                  </span>
                  <span>
                    <span className="co-st-next__name">Checked and generated</span>
                    <span className="co-st-next__who">Photo check runs again, then both candidates</span>
                  </span>
                </li>
                <li className="co-st-next__arrow" aria-hidden="true">
                  <ArrowRightIcon size={18} />
                </li>
                <li className="co-st-next__step">
                  <span className="co-st-next__icon">
                    <CheckCircleIcon aria-hidden="true" />
                  </span>
                  <span>
                    <span className="co-st-next__name">Back to you</span>
                    <span className="co-st-next__who">The order returns to Needs you to pick a proof</span>
                  </span>
                </li>
              </ol>
            </section>
          </div>
        </div>
      </div>
    </Shell>
  );
}
