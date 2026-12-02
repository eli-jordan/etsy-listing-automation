import type { OrderPage } from "../../api/orders";

type Tracking = OrderPage["order"]["tracking"][number];

/** The receipt on Etsy, where the seller messages the buyer. */
export function etsyOrderUrl(receipt: number): string {
  return `https://www.etsy.com/your/orders/sold?order_id=${receipt}`;
}

export const PRINTIFY_ORDERS_URL = "https://printify.com/app/orders";

/** Keyed by the carrier names the app gives Etsy. */
const TRACKERS: Record<string, (number: string) => string> = {
  UPS: (n) => `https://www.ups.com/track?tracknum=${n}`,
  USPS: (n) => `https://tools.usps.com/go/TrackConfirmAction?tLabels=${n}`,
  FedEx: (n) => `https://www.fedex.com/fedextrack/?trknbr=${n}`,
  DHL: (n) => `https://www.dhl.com/global-en/home/tracking.html?tracking-id=${n}`,
};

/** The latest parcel on its carrier's site; otherwise Etsy's receipt shows the tracking. */
export function trackingUrl(receipt: number, tracking: Tracking[]): string {
  const latest = tracking.at(-1);
  const tracker = latest && TRACKERS[latest.carrier];
  return tracker ? tracker(encodeURIComponent(latest.number)) : etsyOrderUrl(receipt);
}
