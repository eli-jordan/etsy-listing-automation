import { TShirtIcon } from "@phosphor-icons/react/dist/csr/TShirt";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { FollowUpRow } from "../../api/followUps";
import type { OrderPage } from "../../api/orders";
import { getListing, listingScenePreviewUrl } from "../../api/listings";
import { mediaKind, pictureFor } from "../../media";
import type { ListingDetail, MediaEntry, TemplateMediaEntry } from "../../types";
import { who } from "../followUps/followUpText";
import { monthDay } from "./orderText";
import { BUYER, BUYER_WRAP, CAPTION, FACTS, FIGURE, LINK } from "./ui";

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
    <span
      className={`${className} fu-picture--none inline-flex items-center justify-center bg-neutral-100 text-ink-45 [&_svg]:h-[55%] [&_svg]:w-[55%]`}
      aria-hidden="true"
    >
      <TShirtIcon />
    </span>
  );
}

function variantLine(item: FollowUpRow["items"][number]): string {
  return [item.variant, item.quantity > 1 ? `×${item.quantity}` : null].filter(Boolean).join(" · ");
}

/** What a regular order's buyer bought, where a custom order shows its design. */
export function ItemStage({ row }: { row: FollowUpRow }) {
  if (row.items.length === 0) return null;
  return (
    <section aria-label="What they bought">
      <ul className="m-0 grid max-w-[56rem] list-none grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-3 p-0">
        {row.items.map((item, index) => {
          const variant = variantLine(item);
          return (
            <li key={`${item.title}-${index}`} className="min-w-0 max-w-[440px]">
              <figure className={FIGURE}>
                <ItemPicture
                  listing={item.listing}
                  variant={item.variant}
                  imageUrl={item.listing_image_url}
                  className="aspect-square w-full rounded-sm border border-divider bg-neutral-100 object-contain"
                />
                <figcaption className={CAPTION}>
                  {item.listing ? (
                    <Link className={LINK} to={`/listings/${encodeURIComponent(item.listing)}`}>
                      <strong>{item.title}</strong>
                    </Link>
                  ) : (
                    <strong>{item.title}</strong>
                  )}
                  {variant && <span className="block">{variant}</span>}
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
export function OrderFacts({ page }: { page: OrderPage }) {
  const row = page.follow_up;
  const parcel = row.parcels.at(-1);
  return (
    <div className={BUYER_WRAP}>
      <section className={BUYER} aria-label="The order">
        <dl className={FACTS}>
          <dt>Buyer</dt>
          <dd>
            {who(page)}{" "}
            <span className="text-ink-60">{`· placed ${monthDay(row.ordered_at)}`}</span>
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
                  <a className={LINK} href={parcel.url} target="_blank" rel="noreferrer">
                    {parcel.number}
                  </a>
                )}
              </>
            ) : (
              <span className="text-ink-60">Not yet</span>
            )}
          </dd>
          <dt>Delivered</dt>
          <dd>
            {row.delivered_at ? (
              monthDay(row.delivered_at)
            ) : (
              <span className="text-ink-60">Not yet</span>
            )}
          </dd>
        </dl>
      </section>
    </div>
  );
}
