import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { CircleIcon } from "@phosphor-icons/react/dist/csr/Circle";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { RadioButtonIcon } from "@phosphor-icons/react/dist/csr/RadioButton";
import { SmileyIcon } from "@phosphor-icons/react/dist/csr/Smiley";
import { OrderStatusTag } from "../../../../src/pages/orders/OrderStatusTag";
import { MARCO, MARCO_ITEM } from "../_fixtures";
import { Shell } from "../_parts";
import "./_ro.css";

export const meta = {
  title: "Regular order · D · conversation",
  viewport: "laptop",
  description:
    "The page reads like the Etsy conversation: the messages already sent and the buyer's reply as bubbles, the message due waiting as a dashed draft at the end with Send under it. Order facts and the three messages sit in a sidebar.",
};

const SHIPPED =
  "Hi Marco,\n\nThanks for your order! It's on its way to you.\nTrack it here: https://www.ups.com/track?tracknum=1Z999AA10123456784";
const CHECK_IN =
  "Hi Marco,\n\nI can see your order has been delivered, and I just wanted to check that everything is okay with it. How do you like it?";

export default function Frame() {
  return (
    <Shell>
      <div className="ro-crumbrow">
        <span className="back-crumb" data-goto="orders-follow-ups/list">
          <ArrowLeftIcon aria-hidden="true" />
          Orders
        </span>
      </div>
      <div className="ro-title" style={{ marginBottom: "var(--space-5, 24px)" }}>
        <h1 className="co-num">#{MARCO.receipt}</h1>
        <OrderStatusTag tone="accent" label={MARCO.label} />
        <span className="ro-muted">Marco · Cat Mom Shirt · Ivory · S</span>
      </div>

      <div className="ro-d">
        <section className="ro-d-convo" aria-label="Your conversation with Marco">
          <div className="ro-d-convo__head">
            <span className="ro-avatar">M</span>
            <span style={{ display: "grid" }}>
              <strong>Marco</strong>
              <span className="ro-muted ro-small">Your Etsy conversation</span>
            </span>
            <span className="ro-link ro-small" style={{ marginLeft: "auto" }}>
              <ArrowSquareOutIcon aria-hidden="true" /> Open on Etsy
            </span>
          </div>
          <div className="ro-d-thread">
            <span className="ro-d-day">Wed 26 Nov</span>
            <div className="ro-msg ro-msg--me">
              {SHIPPED}
              <span className="ro-msg__meta">Shipped note · sent by you</span>
            </div>
            <span className="ro-d-day">Wed 3 Dec</span>
            <div className="ro-msg ro-msg--me">
              {CHECK_IN}
              <span className="ro-msg__meta">Check-in · sent by you</span>
            </div>
            <span className="ro-d-day">Thu 4 Dec</span>
            <div className="ro-msg ro-msg--them">
              {MARCO.reply?.text}
              <span className="ro-msg__meta">Marco · 9:20</span>
            </div>
            <span className="ro-reading">
              <SmileyIcon weight="fill" aria-hidden="true" /> Reads as happy, and no review yet
            </span>
            <div className="ro-msg ro-msg--draft">
              {MARCO.message}
              <span className="ro-msg__meta">Draft review request · not sent</span>
            </div>
          </div>
          <div className="ro-d-composer">
            <div className="ro-actions">
              <button type="button" className="btn btn-primary">
                <PaperPlaneTiltIcon aria-hidden="true" />
                Send on Etsy
              </button>
              <button type="button" className="btn btn-secondary">
                <CopyIcon aria-hidden="true" />
                Copy
              </button>
              <span className="ro-quiet">
                <button type="button" className="btn btn-ghost btn-sm">
                  <PencilSimpleIcon aria-hidden="true" /> Edit wording
                </button>
                <button type="button" className="btn btn-ghost btn-sm">
                  Mark as sent
                </button>
                <button type="button" className="btn btn-ghost btn-sm">
                  Skip
                </button>
              </span>
            </div>
            <span className="ro-muted ro-small">
              Studio assist fills the draft into this conversation on Etsy; you press Send there.
            </span>
          </div>
        </section>

        <aside className="ro-side" aria-label="The order">
          <div style={{ display: "flex", gap: "var(--space-3)", alignItems: "center" }}>
            <img className="ro-thumb" src={MARCO_ITEM.shirt} alt="" width={72} height={72} />
            <span>
              <strong>Cat Mom Shirt</strong>
              <div className="ro-muted ro-small">
                {MARCO_ITEM.variant} · {MARCO_ITEM.price}
              </div>
            </span>
          </div>
          <dl className="ro-facts">
            <dt>Ordered</dt>
            <dd>23 Nov</dd>
            <dt>Shipped</dt>
            <dd>
              26 Nov · <span className="ro-link">UPS {MARCO_ITEM.tracking.slice(-6)}</span>
            </dd>
            <dt>Delivered</dt>
            <dd>2 Dec</dd>
          </dl>
          <div style={{ display: "grid", gap: "var(--space-2)" }}>
            <h2 className="ro-side-title">Follow-up messages</h2>
            <ul className="ro-mini-steps">
              <li className="is-done">
                <CheckCircleIcon weight="fill" aria-hidden="true" /> Shipped note
                <span className="ro-muted ro-small">26 Nov</span>
              </li>
              <li className="is-done">
                <CheckCircleIcon weight="fill" aria-hidden="true" /> Check-in
                <span className="ro-muted ro-small">3 Dec</span>
              </li>
              <li className="is-now">
                <RadioButtonIcon weight="fill" aria-hidden="true" /> Review request
                <span className="ro-muted ro-small">now</span>
              </li>
              <li className="ro-muted">
                <CircleIcon aria-hidden="true" /> Review
              </li>
            </ul>
          </div>
        </aside>
      </div>
    </Shell>
  );
}
