import { client } from "../../api/client";
import { orderPath, type NextAction } from "../../api/orders";
import { etsyOrderUrl, PRINTIFY_ORDERS_URL, trackingUrl, type Parcel } from "./links";

/** What a custom order's Next button does, for the order page's Next card and the phone list's
 * swipe alike, so the two never drift apart. */

/** **Retry**: back to the step the order was blocked in, its stopped run queued again. */
export function retryOrder(receipt: number) {
  return client.POST("/api/orders/{receipt}/retry", orderPath(receipt));
}

/** Where an Etsy, Printify or Track button opens, in a new tab; `null` for one that acts. */
export function nextUrl(
  { does, message, url }: NextAction,
  receipt: number,
  parcels: Parcel[],
): string | null {
  if (does === "etsy") return etsyOrderUrl(receipt, message);
  if (does === "printify") return url ?? PRINTIFY_ORDERS_URL;
  if (does === "track") return trackingUrl(receipt, parcels);
  return null;
}

/** On a phone an Etsy send waits for the computer, where the Chrome extension fills in the
 * message (interactions, *Phone*): what the button says once pressed. */
export function handedOverNote(label: string): string {
  return `Ready on your computer: open this order there and press ${label}. The extension fills in the Etsy message.`;
}

/** Where **Approve in Printify** goes: on an iPhone the OpenPrintifyOrder shortcut (with the
 * web page as `browser`), on Android Printify's app with the web page as its fallback, else the
 * web page in a new tab. The order page's button and the phone list's swipe both use it. */
export function printifyApproval(
  url: string | null | undefined,
  receipt: number,
  phone: boolean,
): { href: string; newTab: boolean; browser?: string } {
  const web = url ?? PRINTIFY_ORDERS_URL;
  if (phone && /\b(?:iPhone|iPad|iPod)\b/.test(navigator.userAgent)) {
    const query = new URLSearchParams({
      name: "OpenPrintifyOrder",
      input: "text",
      text: String(receipt),
    });
    return { href: `shortcuts://run-shortcut?${query}`, newTab: false, browser: web };
  }
  // Chrome follows the browser fallback if no installed Printify activity handles the order URL.
  if (phone && /\bAndroid\b/.test(navigator.userAgent) && web.startsWith("https://printify.com/"))
    return {
      href: `intent://${web.slice("https://".length)}#Intent;scheme=https;package=com.printify.printify;S.browser_fallback_url=${encodeURIComponent(web)};end`,
      newTab: false,
    };
  return { href: web, newTab: true };
}
