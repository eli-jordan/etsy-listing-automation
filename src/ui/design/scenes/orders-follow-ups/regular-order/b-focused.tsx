import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { SmileyIcon } from "@phosphor-icons/react/dist/csr/Smiley";
import { TruckIcon } from "@phosphor-icons/react/dist/csr/Truck";
import { OrderStatusTag } from "../../../../src/pages/orders/OrderStatusTag";
import { MARCO, MARCO_ITEM, MARCO_JOURNEY } from "../_fixtures";
import { Shell } from "../_parts";
import "./_ro.css";

export const meta = {
  title: "Regular order · B · focused",
  viewport: "laptop",
  description:
    "One centred column: the order in a strip, its journey as five stops, the message due as the page's one card with the buyer's reply that led to it, and the history below.",
};

const STOPS = [
  { name: "Ordered", at: "23 Nov", state: "is-done" },
  { name: "Shipped", at: "26 Nov · note sent", state: "is-done" },
  { name: "Delivered", at: "2 Dec", state: "is-done" },
  { name: "Checked in", at: "3 Dec · happy", state: "is-done" },
  { name: "Review", at: "Ask now", state: "is-now" },
];

export default function Frame() {
  return (
    <Shell>
      <div className="ro-b">
        <div>
          <div className="ro-crumbrow">
            <span className="back-crumb" data-goto="orders-follow-ups/list">
              <ArrowLeftIcon aria-hidden="true" />
              Orders
            </span>
          </div>
          <div className="ro-title">
            <h1 className="co-num">#{MARCO.receipt}</h1>
            <OrderStatusTag tone="accent" label={MARCO.label} />
            <span className="tag tag-neutral">Regular</span>
          </div>
        </div>

        <section className="ro-b-strip" aria-label="The order">
          <img className="ro-thumb" src={MARCO_ITEM.shirt} alt="" width={64} height={64} />
          <span className="ro-b-strip__text">
            <span className="ro-b-strip__item">{MARCO_ITEM.title}</span>
            <span className="ro-muted ro-small">
              {MARCO_ITEM.variant} · {MARCO_ITEM.price} · Marco ordered 23 Nov
            </span>
          </span>
          <span className="ro-b-strip__parcel">
            <span>
              <TruckIcon aria-hidden="true" /> Delivered 2 Dec
            </span>
            <span className="ro-link">UPS {MARCO_ITEM.tracking.slice(-6)}</span>
          </span>
        </section>

        <ol className="ro-b-journey" aria-label="Where the order is">
          {STOPS.map((s) => (
            <li key={s.name} className={s.state}>
              <span className="ro-b-dot" aria-hidden="true">
                {s.state === "is-done" && <CheckIcon weight="bold" size={12} />}
              </span>
              <strong>{s.name}</strong>
              <span className="ro-muted">{s.at}</span>
            </li>
          ))}
        </ol>

        <section className="ro-b-card" aria-label="Next step">
          <div>
            <span className="ro-eyebrow">Next</span>
            <h2>Ask Marco for a review</h2>
          </div>
          <p className="ro-b-why">
            <SmileyIcon size={22} weight="fill" color="var(--color-accent-2)" aria-hidden="true" />
            <span>
              <blockquote>“{MARCO.reply?.text}”</blockquote>
              <span className="ro-muted ro-small">
                Marco, 4 Dec · reads as happy, and no review yet
              </span>
            </span>
          </p>
          <div className="ro-bubble">{MARCO.message}</div>
          <span className="ro-bubble-label ro-muted ro-small">What Marco gets</span>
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
                Mark as sent
              </button>
              <button type="button" className="btn btn-ghost btn-sm">
                Skip
              </button>
            </span>
          </div>
        </section>

        <section aria-label="History">
          <h2 className="ro-section-title">History</h2>
          <ol className="ro-b-history">
            {[...MARCO_JOURNEY].reverse().map((s) => (
              <li key={`${s.at}-${s.title}`}>
                <span className="ro-muted co-num">{s.at}</span>
                <span className="ro-muted">{s.who}</span>
                <span>
                  <strong>{s.title}</strong>
                  {s.detail && <span className="ro-muted"> · {s.detail}</span>}
                </span>
              </li>
            ))}
          </ol>
          <p className="ro-small">
            <span className="ro-link">
              <ArrowSquareOutIcon aria-hidden="true" /> Open the order on Etsy
            </span>
          </p>
        </section>
      </div>
    </Shell>
  );
}
