import { useEffect, useRef } from "react";
import type { ReviewListing } from "../../../api/batches";
import { useModal } from "../../../hooks/useModal";
import { words } from "../../../words";
import { Key } from "../parts/Key";
import { ListingThumb } from "../parts/ListingThumb";
import { markOf } from "../reviewRules";

const KEYS = [
  ["↵", "main button"],
  ["F", "flag"],
  ["Z", "zoom all prints"],
  ["← →", "previous, next image"],
  ["K", "previous listing"],
  ["J", "next listing"],
  ["Esc", "first image, or close"],
  ["?", "this list"],
] as const;

/** More than these are shown smaller. */
const FEW = 15;

const needsSeller = (listing: ReviewListing) => !listing.reviewed && markOf(listing) !== null;

/** Every listing of the batch by name, to go anywhere in it, and what the keys do. Lies over the
 * page, under the header. */
export function WholeBatch({
  listings,
  at,
  onGo,
  onClose,
}: {
  listings: readonly ReviewListing[];
  at: number;
  onGo: (row: string) => void;
  onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useModal(panel, onClose);
  useEffect(() => {
    const opener = document.activeElement;
    panel.current?.focus({ preventScroll: true });
    return () => {
      if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    };
  }, []);
  const few = listings.length <= FEW;
  return (
    <div
      ref={panel}
      role="dialog"
      aria-modal="true"
      aria-label="The whole batch"
      tabIndex={-1}
      className={`absolute top-[64px] right-(--edge) z-3 max-h-[calc(100vh-90px)] overflow-auto rounded-[16px] p-[18px] [background:var(--color-neutral-100)] [box-shadow:var(--shadow-md)] [outline:none] ${few ? "w-[620px]" : "w-[780px]"}`}
    >
      <ul
        className={`m-0 grid list-none gap-x-[14px] gap-y-[16px] p-0 ${few ? "grid-cols-[repeat(5,1fr)]" : "grid-cols-[repeat(7,1fr)]"}`}
      >
        {listings.map((listing, place) => (
          <li key={listing.row}>
            <ListingThumb
              listing={listing}
              now={place === at}
              onGo={onGo}
              className="block w-full"
              markClass="w-[24px] border-neutral-100 text-[12px]"
            />
            <span
              aria-hidden="true"
              className={`block pt-[10px] text-xs leading-[1.3] whitespace-normal ${needsSeller(listing) ? "font-bold text-[#8a5f06]" : "text-ink-muted"}`}
            >
              {words(listing.name)}
            </span>
          </li>
        ))}
      </ul>
      <ul
        aria-label="Keys"
        className="m-0 flex list-none flex-wrap gap-x-[18px] gap-y-[7px] p-0 pt-[16px] text-sm text-ink-muted"
      >
        {KEYS.map(([keys, does]) => (
          <li key={does} className="flex items-center gap-[3px]">
            {keys.split(" ").map((key) => (
              <Key key={key} read className="min-w-[21px] bg-ink-8 px-[6px] py-[4px]">
                {key}
              </Key>
            ))}
            <span className="ml-[3px]">{does}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
