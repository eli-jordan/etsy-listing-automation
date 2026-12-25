import type { ReviewListing } from "../../../api/batches";
import { words } from "../../../words";
import { markOf } from "../reviewRules";
import { ListingThumb } from "./ListingThumb";

const needsSeller = (listing: ReviewListing) => !listing.reviewed && markOf(listing) !== null;

/** Every listing of the batch by name, with its sign. A press goes to it. */
export function ListingList({
  listings,
  at,
  onGo,
  className,
}: {
  listings: readonly ReviewListing[];
  /** The place of the one on screen. */
  at: number;
  onGo: (row: string) => void;
  /** Its columns and the room between them. */
  className: string;
}) {
  return (
    <ul className={`m-0 grid list-none p-0 ${className}`}>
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
  );
}
