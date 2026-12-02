// Shared pieces for the custom-orders frames: state tag, proof mockup composite, buyer card.
import { STATE_LABEL, type Order, type OrderState } from "./_fixtures";

export const SCENE = "custom-orders-v3";
export const go = (frame: string) => `${SCENE}/${frame}`;

/** Every order opens the unified order page (variant A by default; [ and ] swap variants in
 * play mode). The row also remembers which order was clicked, so the page shows that order. */
export const ORDER_PAGE = go("order/a-workbench");
const PICK_KEY = "custom-orders:open";

export function rememberOrder(receipt: string) {
  try {
    window.localStorage.setItem(PICK_KEY, receipt);
  } catch {
    /* storage blocked: the page falls back to its default order */
  }
}

/** Read on mount (clear it in an effect, not here: StrictMode runs initializers twice). */
export function readRememberedOrder(): string | null {
  try {
    return window.localStorage.getItem(PICK_KEY);
  } catch {
    return null;
  }
}

export function clearRememberedOrder() {
  try {
    window.localStorage.removeItem(PICK_KEY);
  } catch {
    /* nothing to clear */
  }
}

/** Phone rows: only the pick-a-proof order has a phone page. */
export function orderFrame(o: Order, phone = false): string | undefined {
  if (phone) return o.state === "review" ? go("order-review-phone") : undefined;
  return ORDER_PAGE;
}

const TONE: Record<OrderState, "accent" | "ok" | "warn" | "error" | "neutral" | "busy"> = {
  needs_photo: "warn",
  review: "accent",
  changes: "accent",
  question: "accent",
  printify: "accent",
  blocked: "error",
  generating: "busy",
  proof_sent: "neutral",
  in_production: "neutral",
  shipped: "ok",
  cancelled: "neutral",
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
