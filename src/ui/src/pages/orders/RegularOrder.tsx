import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { TShirtIcon } from "@phosphor-icons/react/dist/csr/TShirt";
import { Link } from "react-router-dom";
import type { FollowUpRow } from "../../api/followUps";
import { listingDesignThumbnailUrl } from "../../api/listings";
import { useIsPhone, useIsPhoneLandscape } from "../../phone/usePhone";
import { FollowUpNext, FollowUpTimeline, MessageSteps } from "../followUps/FollowUpNext";
import { who } from "../followUps/followUpText";
import { etsyOrderUrl } from "./links";
import { OrderHeadRow } from "./OrderHead";
import { monthDay } from "./orderText";

export function ItemPicture({ listing, className }: { listing: string | null; className: string }) {
  return listing ? (
    <img className={className} src={listingDesignThumbnailUrl(listing)} alt="" />
  ) : (
    <span className={`${className} fu-picture--none`} aria-hidden="true">
      <TShirtIcon />
    </span>
  );
}

function Items({ row }: { row: FollowUpRow }) {
  const parcel = row.parcels.at(-1);
  return (
    <section className="fu-items" aria-label="What they bought">
      <ul className="fu-items__list">
        {row.items.map((item, index) => (
          <li key={`${item.title}-${index}`} className="fu-item">
            <ItemPicture listing={item.listing} className="fu-item__picture" />
            <span className="fu-item__text">
              {item.listing ? (
                <Link className="ox-link" to={`/listings/${encodeURIComponent(item.listing)}`}>
                  {item.title}
                </Link>
              ) : (
                item.title
              )}
              <span className="co-muted co-small">
                {[item.variant, item.quantity > 1 ? `×${item.quantity}` : null]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <dl className="ox-facts">
        <dt>Buyer</dt>
        <dd>{who(row)}</dd>
        <dt>Ordered</dt>
        <dd>{monthDay(row.ordered_at)}</dd>
        {row.ship_by && row.shipped_at === null && (
          <>
            <dt>Ship by</dt>
            <dd>{monthDay(row.ship_by)}</dd>
          </>
        )}
        <dt>Shipped</dt>
        <dd>
          {row.shipped_at ? (
            <>
              {monthDay(row.shipped_at)}
              {parcel && ` · ${parcel.carrier || "Tracking"} `}
              {parcel?.url && (
                <a className="ox-link" href={parcel.url} target="_blank" rel="noreferrer">
                  {parcel.number}
                </a>
              )}
            </>
          ) : (
            <span className="co-muted">Not yet</span>
          )}
        </dd>
        <dt>Delivered</dt>
        <dd>
          {row.delivered_at ? (
            monthDay(row.delivered_at)
          ) : (
            <span className="co-muted">Not yet</span>
          )}
        </dd>
      </dl>
    </section>
  );
}

/** A regular order's page: what was bought and its parcel on the left; the follow-up Next
 * card, the three messages and the timeline on the right. */
export function RegularOrder({
  row,
  onChange,
}: {
  row: FollowUpRow;
  onChange: (row: FollowUpRow) => void;
}) {
  const phone = useIsPhone();
  const sideways = useIsPhoneLandscape();
  const facts = [who(row), row.product, row.items[0]?.variant].filter((fact): fact is string =>
    Boolean(fact),
  );
  const next = <FollowUpNext row={row} phone={phone} onChange={onChange} />;
  const steps = <MessageSteps row={row} />;
  const timeline = <FollowUpTimeline row={row} />;
  const items = <Items row={row} />;
  return (
    <div className={phone ? "ox-page ox-page--phone" : "ox-page"}>
      <div className="ox-top">
        <OrderHeadRow receipt={row.receipt} tone={row.tone} label={row.label} facts={facts}>
          <div className="page-head__actions">
            <a
              className="ox-link"
              href={etsyOrderUrl(row.receipt)}
              target="_blank"
              rel="noreferrer"
              title="Open the order on Etsy"
            >
              <ArrowSquareOutIcon aria-hidden="true" /> Etsy
            </a>
          </div>
        </OrderHeadRow>
      </div>
      {phone && !sideways ? (
        <div className="ox-column">
          {next}
          {steps}
          {items}
          {timeline}
        </div>
      ) : (
        <div className="ox-grid">
          <div className="ox-left">{items}</div>
          <aside className="ox-tl-panel" aria-label="Next step and timeline">
            {next}
            {steps}
            {timeline}
          </aside>
        </div>
      )}
    </div>
  );
}
