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

/** What sending a due message takes, before and after its button; the phone list's swipe
 * shows the copied one. */
export function sendHint({
  phone,
  opened,
  copied,
  name,
  linked,
}: {
  phone: boolean;
  opened: boolean;
  copied: boolean;
  name: string;
  linked: boolean;
}): string {
  if (phone && copied)
    return `Copied. Paste it into your conversation with ${name} and send it. This moves on once the app reads the conversation.`;
  if (phone)
    return linked
      ? `Copies the message and opens your conversation with ${name}. Paste it and send it; this moves on once the app reads the conversation.`
      : `Copies the message and opens Etsy Messages. Find ${name}, then paste and send it.`;
  if (opened)
    return linked
      ? `Opened the conversation with ${name}. Use Studio assist to insert the message, then press Send.`
      : `Opened the order on Etsy. Open the conversation with ${name} and use Studio assist to insert the message.`;
  return "Studio assist fills it into the Etsy conversation, and this moves on once you press Send there.";
}
