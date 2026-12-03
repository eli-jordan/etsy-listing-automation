// Shared pieces for the custom-orders frames: state tag, proof mockup composite, buyer card.
import { STATE_LABEL, type Order, type OrderState } from "./_fixtures";

export const SCENE = "custom-orders-v2";
export const go = (frame: string) => `${SCENE}/${frame}`;

/** Where each order opens in play mode. Only orders drawn as their own frame link; the
 * rest (generating, proof sent, shipped) have no frame yet and stay put. */
export function orderFrame(o: Order, phone = false): string | undefined {
  if (phone) return o.state === "review" ? go("order-review-phone") : undefined;
  switch (o.state) {
    case "review":
      return go("order-review");
    case "changes":
      return go("order-changes");
    case "needs_photo":
      return go("order-needs-photo");
    case "printify":
      return go("order-in-printify");
    default:
      return undefined;
  }
}

const TONE: Record<OrderState, "accent" | "ok" | "warn" | "error" | "neutral" | "busy"> = {
  review: "accent",
  changes: "accent",
  needs_photo: "warn",
  printify: "accent",
  blocked: "error",
  proof_sent: "neutral",
  generating: "busy",
  shipped: "ok",
};

export function StateTag({ state }: { state: OrderState }) {
  const tone = TONE[state];
  return (
    <span className={`co-state co-state--${tone}`}>
      <span className="co-state__dot" aria-hidden="true" />
      {STATE_LABEL[state]}
    </span>
  );
}

/** The proof mockup: the design composited on the ordered shirt photo (the real
 * pipeline renders it with the existing mockup templates). */
export function ProofMockup({ shirt, design, label }: { shirt: string; design: string; label?: string }) {
  return (
    <figure className="co-mockup">
      <img className="co-mockup__shirt" src={shirt} alt="" />
      <img className="co-mockup__design" src={design} alt="" />
      {label && <figcaption className="co-mockup__label">{label}</figcaption>}
    </figure>
  );
}

/** Buyer's photo and answers, as Etsy's personalization questions delivered them. */
export function BuyerCard({ order }: { order: Order }) {
  return (
    <section className="co-panel co-buyer">
      <h2 className="co-panel__title">From the buyer</h2>
      <img className="co-buyer__photo" src={order.photo} alt={`Buyer's photo: ${order.pet}`} />
      <dl className="co-facts">
        <dt>Photo</dt>
        <dd>1 upload · cropped to the pet</dd>
        <dt>Name on shirt</dt>
        <dd>{order.text ? <strong>{order.text}</strong> : <span className="co-muted">None given</span>}</dd>
        <dt>Shirt</dt>
        <dd>{order.variant}</dd>
        <dt>Ship by</dt>
        <dd>{order.shipBy}</dd>
      </dl>
    </section>
  );
}
