import { TShirtIcon } from "@phosphor-icons/react/dist/csr/TShirt";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { FollowUpRow } from "../../api/followUps";
import { getListing, listingScenePreviewUrl } from "../../api/listings";
import { mediaKind, pictureFor } from "../../media";
import { useIsPhone, useIsPhoneLandscape } from "../../phone/usePhone";
import type { ListingDetail, MediaEntry, TemplateMediaEntry } from "../../types";
import { FollowUpNext } from "../followUps/FollowUpNext";
import { AskingCard } from "./MessageKind";
import { Timeline } from "./Timeline";
import { TimelineDrawer } from "./TimelineDrawer";
import { who } from "../followUps/followUpText";
import { OrderHeadRow, OrderStages } from "./OrderHead";
import { monthDay } from "./orderText";

function useListingGallery(listing: string | null) {
  const [resolved, setResolved] = useState<{ listing: string; detail: ListingDetail } | null>(null);
  useEffect(() => {
    if (!listing) return;
    let active = true;
    void getListing(listing)
      .then((detail) => {
        if (active) setResolved({ listing, detail });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [listing]);
  return resolved?.listing === listing ? resolved : null;
}

function galleryImage(listing: string, version: string, entry: MediaEntry): string {
  return typeof entry === "string"
    ? pictureFor(entry, null, "full", listing)
    : listingScenePreviewUrl(listing, entry.template, entry.colour ?? null, version, "editor");
}

function orderImages(
  gallery: ReturnType<typeof useListingGallery>,
  variant: string | null,
  etsyImage: string | null | undefined,
) {
  if (!gallery) return [etsyImage];
  const { listing, detail } = gallery;
  const choices = (variant ?? "").split(" · ").map((choice) =>
    choice
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, ""),
  );
  const matching = detail.media.filter(
    (entry): entry is TemplateMediaEntry =>
      typeof entry !== "string" && entry.colour != null && choices.includes(entry.colour),
  );
  const swatch = matching.find((entry) => entry.template === detail.etsy.variation_images);
  const cover = detail.media.find((entry) => mediaKind(entry) === "image");
  const version = detail.modified_at ?? detail.design_content_hash ?? "";
  return [
    swatch && galleryImage(listing, version, swatch),
    ...matching.map((entry) => galleryImage(listing, version, entry)),
    etsyImage,
    cover && galleryImage(listing, version, cover),
  ];
}

export function ItemPicture({
  listing,
  variant,
  imageUrl,
  className,
}: {
  listing: string | null;
  variant: string | null;
  imageUrl: string | null | undefined;
  className: string;
}) {
  const [failed, setFailed] = useState<string[]>([]);
  const gallery = useListingGallery(listing);
  const source = orderImages(gallery, variant, imageUrl).find(
    (url) => url && !failed.includes(url),
  );
  return source ? (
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
  if (row.items.length === 0) return null;
  return (
    <section aria-label="What they bought">
      <ul className="fu-items__list">
        {row.items.map((item, index) => {
          const variant = variantLine(item);
          return (
            <li key={`${item.title}-${index}`} className="fu-item">
              <figure className="ox-stage__fig">
                <ItemPicture
                  listing={item.listing}
                  variant={item.variant}
                  imageUrl={item.listing_image_url}
                  className="fu-item__picture"
                />
                <figcaption>
                  {item.listing ? (
                    <Link className="ox-link" to={`/listings/${encodeURIComponent(item.listing)}`}>
                      <strong>{item.title}</strong>
                    </Link>
                  ) : (
                    <strong>{item.title}</strong>
                  )}
                  {variant && <span className="fu-item__variant">{variant}</span>}
                </figcaption>
              </figure>
            </li>
          );
        })}
      </ul>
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
  onTagged,
}: {
  row: FollowUpRow;
  onChange: (row: FollowUpRow) => void;
  onTagged: () => void;
}) {
  const orderPage = useRef<HTMLDivElement>(null);
  const phone = useIsPhone();
  const sideways = useIsPhoneLandscape();
  const upright = phone && !sideways;
  const stages = row.stages;
  const facts = [who(row), row.product, row.items[0]?.variant].filter((fact): fact is string =>
    Boolean(fact),
  );
  const item = <ItemStage row={row} />;
  const orderFacts = <OrderFacts row={row} />;
  const card = <FollowUpNext row={row} phone={phone} onChange={onChange} />;
  const next = row.asking ? (
    <>
      <AskingCard asking={row.asking} receipt={row.receipt} onTagged={onTagged} />
      {card}
    </>
  ) : (
    card
  );
  const entries = row.entries;
  const timeline = (
    <Timeline
      entries={entries}
      receipt={row.receipt}
      conversationId={row.conversation_id}
      act={null}
      onTagged={onTagged}
    />
  );
  return (
    <div ref={orderPage} className={phone ? "ox-page ox-page--phone" : "ox-page"}>
      <div className="ox-top">
        <OrderHeadRow receipt={row.receipt} tone={row.tone} label={row.label} facts={facts} />
        <OrderStages stages={stages} phone={phone} waiting={row.group === "waiting"} />
        {upright && (
          <TimelineDrawer count={entries.length} orderPage={orderPage}>
            {timeline}
          </TimelineDrawer>
        )}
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
