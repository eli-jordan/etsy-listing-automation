import type { ReviewImage, ReviewListing } from "../../../api/batches";
import { canFlag, hasFlag } from "../reviewRules";
import { Flag } from "./Flag";

/** The look of what lies on an image or beside it, without a colour. */
export const PILL =
  "inline-flex min-h-[30px] items-center gap-[6px] rounded-pill border-0 px-[11px] py-[3px] whitespace-nowrap [box-shadow:0_1px_3px_rgb(32_30_29/14%)] [font:600_var(--text-md)/1.3_var(--font-body)]";

/** What can be done about the image being looked at. Nothing for one every listing has: it is
 * changed in the template, for all of them. */
export function ImageTools({
  listing,
  image,
  onFlag,
}: {
  listing: ReviewListing;
  image: ReviewImage;
  onFlag: (id: string) => void;
}) {
  if (!canFlag(image)) return null;
  return (
    <div className="flex flex-none gap-[6px]">
      <Flag on={hasFlag(listing, image.id)} onFlag={() => onFlag(image.id)} className={PILL} />
    </div>
  );
}
