// The conversations the three fly-out directions show. Hannah and Marco come from the
// etsy-extension scene; Lena (an extra revision past the free ones) is new here. All invented.
import { byReceipt, shirts } from "../custom-orders/_fixtures";
import { earlier, marco, marcoThread, order as hannah, proofText, type Convo, type DayGroup } from "../etsy-extension/_fixtures";

export { earlier, hannah, marco, marcoThread, proofText };
export type { Convo, DayGroup };

const lenaOrder = byReceipt("4269902218");

/** Lena: three revisions made (two free, one free extra); her fourth change request needs a price. */
export const lena: Convo = {
  receipt: lenaOrder.receipt,
  conversationId: "1487730091",
  buyer: "Lena K.",
  buyerInitial: "L",
  buyerPlace: "Madison, Wisconsin",
  listing: lenaOrder.listing,
  listingTitle: "Custom Western Pet Portrait Tee, Cowboy Dog Shirt from Your Photo",
  variant: lenaOrder.variant,
  price: "$34.00",
  ordered: "Ordered Nov 30",
  personalization: "BISCUIT",
  design: lenaOrder.candidates[0].image,
  shirt: shirts.ivory,
  listingDesign: lenaOrder.candidates[0].image,
};

export const lenaThread: DayGroup[] = [
  {
    date: "Wed, Dec 2",
    messages: [
      { from: "seller", time: "4:20 PM", text: "Hi Lena, here's revision 3 with the brown hat and a softer outline. This one's on me, but further revisions cost a little extra.", images: ["design", "mockup"] },
      { from: "buyer", time: "8:05 PM", text: "Oh that's so close!" },
    ],
  },
  {
    date: "Today",
    messages: [{ from: "buyer", time: "10:12 AM", text: "Could Biscuit's bandana be blue instead of red? Last change, I promise!" }],
  },
];

export const priceText =
  "Hi Lena, happy to make Biscuit's bandana blue! You've used the free revisions on this order, " +
  "so this change is $5.50. I'll send you a custom order for it here, and start as soon as it's paid.";

/** Hannah's thread after Send: the proof is the newest message. */
export const sentThread: DayGroup[] = [
  earlier,
  { date: "Today", messages: [{ from: "seller", time: "3:14 PM", text: proofText, images: ["design", "mockup"] }] },
];

/** Every state each direction draws. */
export type State = "closed" | "ready" | "inserted" | "sent" | "reply" | "extra" | "offline" | "outdated" | "popup";

export const STATES: State[] = ["closed", "ready", "inserted", "sent", "reply", "extra", "offline", "outdated", "popup"];

export const convoFor = (s: State): Convo => (s === "reply" ? marco : s === "extra" ? lena : hannah);

export const threadFor = (s: State): DayGroup[] =>
  s === "reply" ? marcoThread : s === "extra" ? lenaThread : s === "sent" ? sentThread : [earlier];

/** How the tool reads at rest: needs you (clay), waiting (sage), done, or off. */
export type Tone = "needs" | "waiting" | "done" | "off";

export const statusFor = (s: State): { label: string; tone: Tone } => {
  switch (s) {
    case "sent":
      return { label: "Proof sent", tone: "waiting" };
    case "reply":
      return { label: "Review revision", tone: "needs" };
    case "extra":
      return { label: "Extra revision requested", tone: "needs" };
    case "offline":
      return { label: "Not connected", tone: "off" };
    case "outdated":
      return { label: "Updating", tone: "off" };
    case "inserted":
      return { label: "Waiting for Send", tone: "needs" };
    default:
      return { label: "Pick a proof", tone: "needs" };
  }
};

export const marcoReply = "Can her eyes be greener like the photo?";
export const lenaReply = "Could Biscuit's bandana be blue instead of red? Last change, I promise!";

/** The toolbar popup: conversations waiting on the seller (the toolbar badge's count). */
export const waiting = [
  { buyer: "Marco T.", status: "Review revision", when: "11:02 AM" },
  { buyer: "Lena K.", status: "Extra revision requested", when: "10:12 AM" },
];
