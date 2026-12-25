import type { ReviewListing } from "../../../api/batches";
import { PhoneSheet } from "../../../phone/PhoneSheet";
import { ListingList } from "../parts/ListingList";
import { SHEET } from "./look";

/** The whole batch over the lower part of a phone, to go anywhere in it. */
export const BatchSheet = ({
  title,
  listings,
  at,
  onGo,
  onClose,
}: {
  title: string;
  listings: readonly ReviewListing[];
  at: number;
  onGo: (row: string) => void;
  onClose: () => void;
}) => (
  <PhoneSheet title={title} onClose={onClose} className={SHEET}>
    <ListingList
      listings={listings}
      at={at}
      onGo={onGo}
      className="grid-cols-4 gap-x-[10px] gap-y-[12px] p-[5px]"
    />
  </PhoneSheet>
);
