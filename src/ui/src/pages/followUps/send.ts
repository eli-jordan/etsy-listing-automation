import { currentEtsyUrl, ETSY_URL } from "../../api/appConfig";
import type { FollowUpKind } from "../../api/followUps";
import { etsyOrderUrl } from "../orders/links";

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
  const base = currentEtsyUrl();
  const folder = base === ETSY_URL ? "/all" : "";
  const path = conversationId ? `/${conversationId}` : folder;
  return `${base}/messages${path}`;
}
