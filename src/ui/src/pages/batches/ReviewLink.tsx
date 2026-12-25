import { useEffect } from "react";
import { Link } from "react-router-dom";
import type { BatchRow } from "../../api/batches";
import { lazyChunk } from "../../lazyChunk";
import { useIsPhone } from "../../phone/usePhone";
import { DEFERRED_PAGES } from "../../shell/deferredPages";
import { reviewUrl } from "../editor/wayBack";
import { waitsForReview } from "./rowKinds";

const review = lazyChunk(DEFERRED_PAGES["/batches/:id/review"]);

/** Opens the review of a batch that has a listing to review. Its code is on its way by the time of
 * the press: once the pointer is here or, on a phone, once the page is quiet. */
export function ReviewLink({ batch, rows }: { batch: string; rows: readonly BatchRow[] }) {
  const isPhone = useIsPhone();
  const isOffered = rows.some((row) => row.reviewable);
  useEffect(() => (isPhone && isOffered ? review.whenQuiet() : undefined), [isPhone, isOffered]);
  if (!isOffered) return null;
  const left = rows.filter(waitsForReview).length;
  return (
    <Link
      className={`btn ${left > 0 ? "btn-primary" : "btn-secondary"} phone:min-h-[48px] phone:rounded-[14px]`}
      to={reviewUrl(batch)}
      onPointerEnter={review.ahead}
      onFocus={review.ahead}
    >
      Review{left > 0 && ` ${left} ${left === 1 ? "listing" : "listings"}`}
    </Link>
  );
}
