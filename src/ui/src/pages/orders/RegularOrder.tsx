import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { TShirtIcon } from "@phosphor-icons/react/dist/csr/TShirt";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { FollowUpRow } from "../../api/followUps";
import { listingDesignThumbnailUrl } from "../../api/listings";
import { useIsPhone, useIsPhoneLandscape } from "../../phone/usePhone";
import { FollowUpNext } from "../followUps/FollowUpNext";
import { Timeline } from "./Timeline";
import { TimelineDrawer } from "./TimelineDrawer";
import { who } from "../followUps/followUpText";
import { etsyOrderUrl } from "./links";
import { OrderHeadRow, PhoneSteps, Stepper } from "./OrderHead";
import { monthDay } from "./orderText";

export function ItemPicture({
  listing,
  imageUrl,
  className,
}: {
  listing: string | null;
  imageUrl: string | null | undefined;
  className: string;
}) {
  const source = imageUrl ?? (listing ? listingDesignThumbnailUrl(listing) : null);
  const [failed, setFailed] = useState<string | null>(null);
  return source && failed !== source ? (
    <img className={className} src={source} alt="" onError={() => setFailed(source)} />
  ) : (
    <span className={`${className} fu-picture--none`} aria-hidden="true">
      <TShirtIcon />
    </span>
  );
}

function variantLine(item: FollowUpRow["items"][number]): string {
  return [item.variant, item.quantity > 1 ? `×${item.quantity}` : null].filter(Boolean).join(" · ");
}

function ItemStage({ row }: { row: FollowUpRow }) {
  const [first, ...more] = row.items;
  if (!first) return null;
  return (
    <section className="ox-stage fu-stage" aria-label="What they bought">
      <figure className="ox-stage__fig">
        <div className="ox-stage__art fu-stage__art">
          <ItemPicture
            listing={first.listing}
            imageUrl={first.listing_image_url}
            className="fu-stage__img"
          />
        </div>
        <figcaption>
          {first.listing ? (
            <Link className="ox-link" to={`/listings/${encodeURIComponent(first.listing)}`}>
              <strong>{first.title}</strong>
            </Link>
          ) : (
            <strong>{first.title}</strong>
          )}
          {variantLine(first) && ` · ${variantLine(first)}`}
        </figcaption>
      </figure>
      {more.length > 0 && (
        <ul className="fu-items__list" aria-label="Also in this order">
          {more.map((item, index) => (
            <li key={`${item.title}-${index}`} className="fu-item">
              <ItemPicture
                listing={item.listing}
                imageUrl={item.listing_image_url}
                className="fu-item__picture"
              />
              <span className="fu-item__text">
                {item.title}
                <span className="co-muted co-small">{variantLine(item)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Under the item, as the custom order's buyer panel sits under its design. */
function OrderFacts({ row }: { row: FollowUpRow }) {
  const parcel = row.parcels.at(-1);
  return (
    <div className="ox-buyer-wrap">
      <section className="ox-buyer" aria-label="The order">
        <dl className="ox-facts">
          <dt>Buyer</dt>
          <dd>
            {who(row)} <span className="co-muted">{`· placed ${monthDay(row.ordered_at)}`}</span>
          </dd>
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
    </div>
  );
}

/** A regular order's page, laid out as a custom order's: its stages across the top; what was
 * bought and the order's facts on the left; on the right the Next card (the message to send
 * when one is ready) and the timeline. A phone held upright puts the Next card first and the
 * timeline in a drawer. */
export function RegularOrder({
  row,
  onChange,
}: {
  row: FollowUpRow;
  onChange: (row: FollowUpRow) => void;
}) {
  const phone = useIsPhone();
  const sideways = useIsPhoneLandscape();
  const upright = phone && !sideways;
  const stages = row.stages;
  const facts = [who(row), row.product, row.items[0]?.variant].filter((fact): fact is string =>
    Boolean(fact),
  );
  const item = <ItemStage row={row} />;
  const orderFacts = <OrderFacts row={row} />;
  const next = <FollowUpNext row={row} phone={phone} onChange={onChange} />;
  const entries = row.entries;
  const timeline = <Timeline entries={entries} receipt={row.receipt} act={null} />;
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
        {phone ? <PhoneSteps stages={stages} /> : <Stepper stages={stages} />}
        {upright && <TimelineDrawer count={entries.length}>{timeline}</TimelineDrawer>}
      </div>
      {upright ? (
        <div className="ox-column">
          {next}
          {item}
          {orderFacts}
        </div>
      ) : (
        <div className="ox-grid">
          <div className="ox-left">
            {item}
            {orderFacts}
          </div>
          <aside className="ox-tl-panel" aria-label="Next step and timeline">
            {next}
            {timeline}
          </aside>
        </div>
      )}
    </div>
  );
}
