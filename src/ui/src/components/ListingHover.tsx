import type { ReactNode } from "react";
import { listingDesignThumbnailUrl } from "../api/listings";
import type { ListingSummary } from "../types";
import { StatusTag } from "./StatusTag";

/** Decorative: the row's name beside it is what a screen reader reads. */
function DesignThumb({
  design,
  version,
  eager = false,
}: {
  design: string | null;
  version?: string | null;
  eager?: boolean;
}) {
  if (design === null)
    return (
      <span className="listing-thumb block [background:linear-gradient(135deg,var(--color-neutral-200),var(--color-neutral-300))]" />
    );
  return (
    <img
      className="listing-thumb"
      src={listingDesignThumbnailUrl(design, version)}
      alt=""
      loading={eager ? "eager" : "lazy"}
      decoding={eager ? "sync" : "async"}
    />
  );
}

/** Shown on the row's hover or focus, with nothing to fetch: it shows what the row already has.
 * A touch screen has no hover to wait for, so a tap would flash it: the phone hides it. */
function ListingCard({ listing }: { listing: ListingSummary }) {
  return (
    <span className="listing-popup pointer-events-none invisible absolute top-[calc(100%+8px)] left-0 z-20 flex w-[220px] cursor-default flex-col rounded-md border border-divider bg-neutral-100 p-3 opacity-0 [box-shadow:var(--shadow-md)] [transform:translateY(-4px)] [transition:opacity_0.12s_ease,transform_0.12s_ease] group-focus-within/card:pointer-events-auto group-focus-within/card:visible group-focus-within/card:opacity-100 group-focus-within/card:[transform:translateY(0)] group-hover/card:pointer-events-auto group-hover/card:visible group-hover/card:opacity-100 group-hover/card:[transform:translateY(0)] phone:hidden">
      {listing.design !== null && (
        <img
          className="w-full h-[100px] object-contain rounded-sm mb-2 bg-neutral-200"
          src={listingDesignThumbnailUrl(listing.design, listing.design_version)}
          alt=""
          loading="lazy"
          decoding="async"
        />
      )}
      <span className="font-bold text-md mb-[2px]">{listing.name}</span>
      <span className="text-xs text-ink-soft mb-[8px]">{listing.garment_profile}</span>
      <span className="flex items-center justify-between text-xs text-ink-soft">
        <StatusTag status={listing.status} />
        <span>
          {listing.colour_count} {listing.colour_count === 1 ? "colour" : "colours"}
        </span>
      </span>
    </span>
  );
}

export function ListingHover({
  listing,
  design,
  designVersion,
  eager = false,
  children,
}: {
  listing: ListingSummary | null;
  /** Fallback design name while `listing` is still loading, keeping one stable `<img>` element. */
  design?: string | null;
  designVersion?: string | null;
  eager?: boolean;
  children: ReactNode;
}) {
  return (
    <span className="listing-hover group/card relative inline-flex cursor-pointer items-center gap-[10px] [&:hover_.listing-row\_\_link]:text-accent-700">
      <DesignThumb
        design={listing !== null ? listing.design : (design ?? null)}
        version={listing?.design_version ?? designVersion ?? null}
        eager={eager}
      />
      {children}
      {listing !== null && <ListingCard listing={listing} />}
    </span>
  );
}
