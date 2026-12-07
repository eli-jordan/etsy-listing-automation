import { TShirtIcon } from "@phosphor-icons/react/dist/csr/TShirt";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { FollowUpRow } from "../../api/followUps";
import { getListing, listingScenePreviewUrl } from "../../api/listings";
import { mediaKind, pictureFor } from "../../media";
import { useIsPhone, useIsPhoneLandscape } from "../../phone/usePhone";
import { FollowUpNext } from "../followUps/FollowUpNext";
import { Timeline } from "./Timeline";
import { TimelineDrawer } from "./TimelineDrawer";
import { who } from "../followUps/followUpText";
import { OrderHeadRow, PhoneSteps, Stepper } from "./OrderHead";
import { monthDay } from "./orderText";

function useGalleryImage(listing: string | null) {
  const [resolved, setResolved] = useState<{ listing: string; url: string } | null>(null);
  useEffect(() => {
    if (!listing) return;
    let active = true;
    void getListing(listing)
      .then((detail) => {
        const cover = detail.media.find((entry) => mediaKind(entry) === "image");
        if (!active || cover === undefined) return;
        const version = detail.modified_at ?? detail.design_content_hash ?? "";
        const url =
          typeof cover === "string"
            ? pictureFor(cover, null, "full", listing)
            : listingScenePreviewUrl(
                listing,
                cover.template,
                cover.colour ?? null,
                version,
                "editor",
              );
        setResolved({ listing, url });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [listing]);
  return resolved?.listing === listing ? resolved.url : null;
}

export function ItemPicture({
  listing,
  imageUrl,
  className,
}: {
  listing: string | null;
  imageUrl: string | null | undefined;
  className: string;
}) {
  const [failed, setFailed] = useState<string[]>([]);
  const remote = imageUrl && !failed.includes(imageUrl) ? imageUrl : null;
  const gallery = useGalleryImage(remote ? null : listing);
  const source = remote ?? gallery;
  return source && !failed.includes(source) ? (
    <img
      className={className}
      src={source}
      alt=""
      loading="lazy"
      onError={() => setFailed((previous) => [...previous, source])}
    />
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
  const timeline = (
    <Timeline
      entries={entries}
      receipt={row.receipt}
      conversationId={row.conversation_id}
      act={null}
    />
  );
  return (
    <div className={phone ? "ox-page ox-page--phone" : "ox-page"}>
      <div className="ox-top">
        <OrderHeadRow receipt={row.receipt} tone={row.tone} label={row.label} facts={facts} />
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
