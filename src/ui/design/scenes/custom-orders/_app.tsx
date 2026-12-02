// The whole custom-designs prototype in one frame per device. Screens are ordinary components
// (the _screen-*.tsx files); any element with data-route="<scene>/<screen>" navigates inside
// the frame, so one frame plays the full flow: Custom orders → order → Etsy extension → back,
// Listings → custom listing setup. Each device maps the same route ids to its own screens.
import { useEffect, useState, type ComponentType, type MouseEvent } from "react";
import ProofInserted from "../etsy-extension/_screen-proof-inserted";
import ProofReady from "../etsy-extension/_screen-proof-ready";
import ExtPopup from "../etsy-extension/_screen-popup";
import ReplyCaptured from "../etsy-extension/_screen-reply-captured";
import CustomListing from "./_screen-custom-listing";
import CustomListingPhone from "./_screen-custom-listing-phone";
import Listings from "./_screen-listings";
import ListingsPhone from "./_screen-listings-phone";
import Order from "./_screen-order";
import OrderPhone from "./_screen-order-phone";
import Orders from "./_screen-orders";
import OrdersPhone from "./_screen-orders-phone";

export type Device = "desktop" | "phone" | "landscape";

const DESKTOP: Record<string, ComponentType> = {
  "custom-orders/orders": Orders,
  "custom-orders/order": Order,
  "custom-orders/listings": Listings,
  "custom-orders/custom-listing": CustomListing,
  "etsy-extension/proof-ready": ProofReady,
  "etsy-extension/proof-inserted": ProofInserted,
  "etsy-extension/reply-captured": ReplyCaptured,
  "etsy-extension/popup": ExtPopup,
};

/** Phone screens answer both the desktop ids and their own -phone ids, so a link written
 * for one device still lands somewhere sensible on the other. */
const PHONE: Record<string, ComponentType> = {
  "custom-orders/orders": OrdersPhone,
  "custom-orders/orders-phone": OrdersPhone,
  "custom-orders/order": OrderPhone,
  "custom-orders/order-review-phone": OrderPhone,
  "custom-orders/listings": ListingsPhone,
  "custom-orders/listings-phone": ListingsPhone,
  "custom-orders/custom-listing": CustomListingPhone,
  "custom-orders/custom-listing-phone": CustomListingPhone,
};

export const ROUTES: Record<Device, Record<string, ComponentType>> = { desktop: DESKTOP, phone: PHONE, landscape: PHONE };

export function Prototype({ device, start = "custom-orders/orders" }: { device: Device; start?: string }) {
  const table = ROUTES[device];
  const [route, setRoute] = useState(start);
  const Screen = table[route] ?? table[start];

  function onClick(e: MouseEvent) {
    const el = (e.target as Element).closest?.("[data-route]");
    const next = el?.getAttribute("data-route");
    if (!next || !table[next] || next === route) return;
    setRoute(next);
    window.scrollTo(0, 0);
  }

  return (
    <div className="proto-root" onClick={onClick} data-device={device}>
      {device === "landscape" && <PhoneLandscapeStyles />}
      <Screen key={route} />
    </div>
  );
}

/* The app shows its phone layout on a landscape phone only for a touch screen
   ("(pointer: coarse) and (orientation: landscape) and (max-height: 500px)"), which a canvas
   frame never is. This frame loads the same phone stylesheets with the pointer test removed,
   so the 844 × 390 frame renders what the phone shows on its side. */
const PHONE_CSS = import.meta.glob("../../../src/phone/*.css", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

export function PhoneLandscapeStyles() {
  useEffect(() => {
    const style = document.createElement("style");
    style.dataset.protoLandscape = "";
    style.textContent = Object.values(PHONE_CSS)
      .map((css) => css.replace(/\(pointer:\s*coarse\)\s*and\s*/g, ""))
      .join("\n");
    document.head.appendChild(style);
    return () => style.remove();
  }, []);
  return null;
}
