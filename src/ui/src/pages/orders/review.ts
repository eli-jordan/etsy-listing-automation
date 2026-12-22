// Sending from the order's timeline: every send button on the page, the list and a
// swipe leads to the message at the timeline's end, where the seller reads the conversation
// above it before pressing Send. A new ship-by date's note waits there too, built from the
// date the ship-by card picked.
import { createContext, useContext } from "react";
import type { OrderDraft } from "../../api/orders";

/** The timeline entry's id, and the hash that opens the order at it. */
export const OUTGOING = "outgoing";

export type MessageKind = OrderDraft["kind"];

export function scrollToOutgoing(behavior: ScrollBehavior = "smooth") {
  // Its end, where Send is: a long message would otherwise put the buttons below the fold.
  document.getElementById(OUTGOING)?.scrollIntoView({ behavior, block: "end" });
}

/** The order page's address at the message to send. */
export const reviewPath = (receipt: number) => `/orders/${receipt}#${OUTGOING}`;

/** A new ship-by date's note, waiting at the timeline's end until it is sent or dropped. */
export interface ShipByDraft {
  from: string;
  to: string;
  /** The note the app fills for the new date; null leaves Etsy's own. */
  note: string | null;
}

export const Drafting = createContext<{
  shipBy: ShipByDraft | null;
  review: (draft: ShipByDraft | null) => void;
}>({ shipBy: null, review: () => {} });

export const useShipByDraft = () => useContext(Drafting);
