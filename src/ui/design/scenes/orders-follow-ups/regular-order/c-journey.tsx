import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { FlagCheckeredIcon } from "@phosphor-icons/react/dist/csr/FlagCheckered";
import { PackageIcon } from "@phosphor-icons/react/dist/csr/Package";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { ShoppingBagIcon } from "@phosphor-icons/react/dist/csr/ShoppingBag";
import { StarIcon } from "@phosphor-icons/react/dist/csr/Star";
import { TruckIcon } from "@phosphor-icons/react/dist/csr/Truck";
import type { ReactNode } from "react";
import { OrderStatusTag } from "../../../../src/pages/orders/OrderStatusTag";
import { MARCO, MARCO_ITEM, MARCO_JOURNEY, type JourneyStep } from "../_fixtures";
import { Shell } from "../_parts";
import "./_ro.css";

export const meta = {
  title: "Regular order · C · journey",
  viewport: "laptop",
  description:
    "The order as one journey, oldest at the top: every message, parcel update and reply in order, the step due open as a card where it falls, what comes after it greyed. The order's facts sit in a sidebar.",
};

function icon(step: JourneyStep): ReactNode {
  if (step.kind === "order") return <ShoppingBagIcon aria-hidden="true" />;
  if (step.kind === "reply") return "M";
  if (step.kind === "sent") return <PaperPlaneTiltIcon aria-hidden="true" />;
  return step.title.startsWith("Delivered") ? (
    <PackageIcon aria-hidden="true" />
  ) : (
    <TruckIcon aria-hidden="true" />
  );
}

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
        <span className="ro-muted">Marco · Cat Mom Shirt</span>
      </div>

      <div className="ro-c">
        <ol className="ro-c-journey" aria-label="The order so far">
          {MARCO_JOURNEY.map((s) => (
            <li key={`${s.at}-${s.title}`} className={`ro-c-step ro-c-step--${s.kind}`}>
              <span className="ro-c-icon">{icon(s)}</span>
              <span className="ro-c-line">
                <span className="ro-c-line__head">
                  <span className="ro-c-line__title">{s.title}</span>
                  <span className="ro-muted ro-small">
                    {s.at} · {s.who}
                  </span>
                </span>
                {s.detail && <span className="ro-muted ro-small">{s.detail}</span>}
                {s.kind === "reply" && (
                  <span className="ro-small" style={{ color: "var(--color-accent-2-800)" }}>
                    Reads as happy · says they love it
                  </span>
                )}
              </span>
            </li>
          ))}
          <li className="ro-c-step ro-c-step--due">
            <span className="ro-c-icon">
              <StarIcon weight="fill" aria-hidden="true" />
            </span>
            <section className="ro-c-due" aria-label="Next step">
              <div>
                <span className="ro-eyebrow">Now</span>
                <h2>Ask Marco for a review</h2>
                <span className="ro-muted ro-small">
                  He's happy and hasn't reviewed. Studio assist fills this into your Etsy
                  conversation; you press Send.
                </span>
              </div>
              <p className="ro-c-message">{MARCO.message}</p>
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
          </li>
          <li className="ro-c-step ro-c-step--later">
            <span className="ro-c-icon">
              <FlagCheckeredIcon aria-hidden="true" />
            </span>
            <span className="ro-c-line">
              <span className="ro-c-line__title">Review</span>
              <span className="ro-muted ro-small">
                Done once Marco leaves one; nothing more is sent.
              </span>
            </span>
          </li>
        </ol>

        <aside className="ro-side" aria-label="The order">
          <img className="ro-thumb ro-side__photo" src={MARCO_ITEM.shirt} alt="" />
          <div>
            <strong>{MARCO_ITEM.title}</strong>
            <div className="ro-muted ro-small">
              {MARCO_ITEM.variant} · {MARCO_ITEM.price}
            </div>
          </div>
          <dl className="ro-facts">
            <dt>Buyer</dt>
            <dd>Marco</dd>
            <dt>Ordered</dt>
            <dd>23 Nov</dd>
            <dt>Shipped</dt>
            <dd>
              26 Nov · <span className="ro-link">UPS {MARCO_ITEM.tracking.slice(-6)}</span>
            </dd>
            <dt>Delivered</dt>
            <dd>2 Dec</dd>
          </dl>
          <span className="ro-link ro-small">
            <ArrowSquareOutIcon aria-hidden="true" /> Open on Etsy
          </span>
        </aside>
      </div>
    </Shell>
  );
}
