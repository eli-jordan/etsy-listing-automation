import { orderImageUrl, type OrderRow } from "../../api/orders";
import { ItemPicture } from "./RegularOrder";

const PHOTO = "bg-neutral-200 object-cover";

/** A row's picture: the custom order's photo, or the item a regular order's buyer bought, whole
 * unless `fill`. `className` sizes and rounds it. */
export function OrderPicture({
  row,
  className,
  fill = false,
}: {
  row: OrderRow;
  className: string;
  fill?: boolean;
}) {
  if (row.photo)
    return (
      <img
        className={`${PHOTO} ${className}`}
        src={orderImageUrl(row.receipt, row.photo, "thumbnail")}
        alt=""
        draggable={false}
      />
    );
  if (!row.custom)
    return (
      <ItemPicture
        listing={row.design}
        variant={row.variant}
        imageUrl={row.listing_image_url}
        size="tile"
        className={`bg-neutral-100 ${fill ? "object-cover" : "object-contain"} ${className}`}
      />
    );
  return <span className={`${PHOTO} ${className}`} aria-hidden="true" />;
}
