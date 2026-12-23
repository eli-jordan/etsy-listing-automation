import { currentEtsyUrl, onSimulator } from "../../api/appConfig";
import type { FollowUpKind } from "../../api/followUps";
import type { NextAction, CustomOrderPage } from "../../api/orders";

export type Parcel = CustomOrderPage["custom"]["order"]["parcels"][number];

type MessageKind = NonNullable<NextAction["message"]> | FollowUpKind;

/** The receipt on Etsy (or a buyer simulator's stand-in), where the seller messages the buyer.
 * A send names the message in the fragment, which Etsy never sees, for the extension to fill. */
export function etsyOrderUrl(receipt: number, message?: MessageKind | null): string {
  const url = `${currentEtsyUrl()}/your/orders/sold?order_id=${receipt}`;
  return message ? `${url}#studio-assist=${message}` : url;
}

/** The receipt on Etsy with the new ship-by date in the fragment, in the epoch seconds Etsy's
 * own dialog uses, for the extension to fill in. */
export function etsyShipByUrl(receipt: number, to: string): string {
  return `${etsyOrderUrl(receipt)}#studio-assist-ship-by=${Date.parse(to) / 1000}`;
}

export function etsyConversationUrl(conversation: number): string {
  return `${currentEtsyUrl()}/messages/${conversation}`;
}

export const PRINTIFY_ORDERS_URL = "https://printify.com/app/orders";

/** The order in Printify; on a buyer simulator, its fake Printify's controls, on the buyer's
 * conversation page. */
export function printifyUrl(url: string | null | undefined, receipt: number): string {
  if (onSimulator()) return `${currentEtsyUrl()}/messages/${receipt}`;
  return url ?? PRINTIFY_ORDERS_URL;
}

/** Keyed by the carrier names the app gives Etsy. */
const TRACKERS: Record<string, (number: string) => string> = {
  UPS: (n) => `https://www.ups.com/track?tracknum=${n}`,
  USPS: (n) => `https://tools.usps.com/go/TrackConfirmAction?tLabels=${n}`,
  FedEx: (n) => `https://www.fedex.com/fedextrack/?trknbr=${n}`,
  DHL: (n) => `https://www.dhl.com/global-en/home/tracking.html?tracking-id=${n}`,
};

/** The latest parcel on its carrier's site; otherwise Etsy's receipt shows the tracking. */
export function trackingUrl(receipt: number, parcels: Parcel[]): string {
  const latest = parcels.at(-1);
  const tracker = latest && TRACKERS[latest.carrier];
  return tracker ? tracker(encodeURIComponent(latest.number)) : etsyOrderUrl(receipt);
}
