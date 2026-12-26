import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { CurrencyDollarIcon } from "@phosphor-icons/react/dist/csr/CurrencyDollar";
import { FlagIcon } from "@phosphor-icons/react/dist/csr/Flag";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import type { ReactNode } from "react";
import type { ReviewListing } from "../../../api/batches";
import { EmptyThumb } from "../../../components/ui/EmptyState";
import { galleryPicture } from "../../../media";
import { words } from "../../../words";
import { arranged, isVideo } from "../images";
import { type Mark, markOf } from "../reviewRules";
import { usePicture } from "./usePicture";

function Thumb({ url }: { url: string }) {
  const picture = usePicture(url);
  if (picture.failed) return <EmptyThumb className="size-full rounded-[8px]" />;
  return (
    <img
      key={picture.key}
      src={picture.src}
      alt=""
      draggable={false}
      decoding="sync"
      fetchPriority="low"
      onError={picture.onError}
    />
  );
}

function thumbUrl(listing: ReviewListing): string | null {
  const { first } = arranged(listing);
  // Only a clip is first when the gallery has nothing else, and it has no small picture.
  if (first === undefined || isVideo(first)) return null;
  return galleryPicture(listing, first.entry, { size: "tile" });
}

const SIGNS: Record<Mark["sign"], ReactNode> = {
  approved: <CheckIcon weight="bold" />,
  flagged: <FlagIcon weight="fill" />,
  price: <CurrencyDollarIcon weight="bold" className="text-[1.3em]" />,
  warning: <WarningIcon weight="fill" className="text-[1.3em]" />,
};

/** A listing by its first image, with the sign of what was decided or what it needs. A press goes
 * to it. */
export function ListingThumb({
  listing,
  now,
  onGo,
  className,
  markClass,
}: {
  listing: ReviewListing;
  /** It is the one on screen. */
  now: boolean;
  onGo: (row: string) => void;
  /** Its width. */
  className: string;
  /** The sign's size, and the colour of what is behind it as its border's. */
  markClass: string;
}) {
  const url = thumbUrl(listing);
  const mark = markOf(listing);
  const name = mark ? `${words(listing.name)}, ${mark.says}` : words(listing.name);
  return (
    <button
      type="button"
      title={name}
      aria-label={name}
      aria-current={now ? "true" : undefined}
      onClick={() => onGo(listing.row)}
      className={`relative aspect-square cursor-pointer rounded-[8px] border-0 bg-surface p-0 hover:[&>img]:opacity-100 [&>img]:block [&>img]:size-full [&>img]:rounded-[8px] [&>img]:object-cover aria-[current]:[outline:3px_solid_var(--color-accent)] aria-[current]:[outline-offset:2px] aria-[current]:focus-visible:[outline-color:var(--color-text)] ${className} ${listing.reviewed && !now ? "[&>img]:opacity-72" : ""}`}
    >
      {url === null ? <EmptyThumb className="size-full rounded-[8px]" /> : <Thumb url={url} />}
      {mark && (
        <span
          aria-hidden="true"
          className={`absolute -right-[3px] -bottom-[3px] grid aspect-square place-items-center rounded-[50%] border-2 border-solid ${markClass} ${mark.sign === "approved" ? "bg-accent-2-700 text-[#fff]" : "bg-warning text-warning-ink"}`}
        >
          {SIGNS[mark.sign]}
        </span>
      )}
    </button>
  );
}
