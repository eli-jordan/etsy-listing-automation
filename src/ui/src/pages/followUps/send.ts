import { currentEtsyUrl } from "../../api/appConfig";
import type { FollowUpKind } from "../../api/followUps";
import { etsyOrderUrl } from "../orders/links";

/** **Send on Etsy**: the order on Etsy with the message handed to Studio assist, which fills
 * the reply box in the buyer's conversation. The seller presses Send there. */
export function openOnEtsy(receipt: number, kind: FollowUpKind): void {
  window.open(etsyOrderUrl(receipt, kind), "_blank", "noopener");
}

/** Where a phone opens the buyer: their conversation once the extension has read it, else the
 * order. Both are links the Sell on Etsy app claims, so the app opens instead of the browser. */
export function etsyAppUrl(receipt: number, conversationId: number | null): string {
  return conversationId ? `${currentEtsyUrl()}/messages/${conversationId}` : etsyOrderUrl(receipt);
}
