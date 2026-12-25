import type { LargeProps } from "./images";
import { hasFlag } from "./reviewRules";
import type { End } from "./useEnd";
import { useZoom } from "./useZoom";

/** The image that is open large over the last screen, and what can be done with it. */
export function useLarge({ large, reviewing, onLarge }: End): LargeProps | null {
  const { zoomed, toggle } = useZoom(large?.listing.row ?? "");
  if (!large) return null;
  const { listing, image } = large;
  return {
    listing,
    image,
    count: reviewing.review.listings.length,
    zoomed,
    onZoom: toggle,
    onLook: (id) => onLarge(listing, { id }),
    onFlag: (id) => reviewing.flag(listing, id, !hasFlag(listing, id)),
    onClose: () => onLarge(null),
  };
}
