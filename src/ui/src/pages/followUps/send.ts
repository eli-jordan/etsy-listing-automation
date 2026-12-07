import { currentEtsyUrl, ETSY_URL } from "../../api/appConfig";
import type { FollowUpKind } from "../../api/followUps";
import { etsyConversationUrl, etsyOrderUrl } from "../orders/links";

export function openOnEtsy(
  receipt: number,
  kind: FollowUpKind,
  conversationId: number | null,
): void {
  const url = conversationId
    ? `${etsyAppUrl(conversationId)}#studio-assist=${kind}&order_id=${receipt}`
    : etsyOrderUrl(receipt, kind);
  window.open(url, "_blank", "noopener");
}

export function etsyAppUrl(conversationId: number | null): string {
  if (conversationId !== null) return etsyConversationUrl(conversationId);
  const base = currentEtsyUrl();
  return `${base}/messages${base === ETSY_URL ? "/all" : ""}`;
}
