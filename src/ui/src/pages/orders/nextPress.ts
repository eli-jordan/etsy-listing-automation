import { client } from "../../api/client";
import { orderPath, type NextAction } from "../../api/orders";
import { onSimulator } from "../../api/appConfig";
import { etsyOrderUrl, printifyUrl, trackingUrl, type Parcel } from "./links";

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
  if (does === "printify") return printifyUrl(url, receipt);
  if (does === "track") return trackingUrl(receipt, parcels);
  return null;
}

/** Where an order opens in Printify: on an iPhone the OpenPrintifyOrder shortcut (with the
 * web page as `browser`), on Android Printify's app with the web page as its fallback, else the
 * web page in a new tab. **Approve in Printify**, the phone list's swipe and the
 * list's menu all use it. */
export function printifyOrderLink(
  url: string | null | undefined,
  receipt: number,
  phone: boolean,
): { href: string; newTab: boolean; browser?: string } {
  const web = printifyUrl(url, receipt);
  if (onSimulator()) return { href: web, newTab: true };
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
