// Send from your phone: two orders with a message waiting, the Etsy conversation each one
// has, and the computer whose Chrome extension does the sending.
import shirtCrimson from "../../assets/template-cards/folded-crimson.jpg";
import shirtYam from "../../assets/template-cards/folded-yam.jpg";

export const SHOP = "Naturally Inked Studio";
export const COMPUTER = "Studio PC";

/** A line in the Etsy conversation: the buyer, the seller, or Etsy's own note about the order. */
export type ChatLine =
  | { from: "buyer" | "seller"; at: string; text: string; kind?: string; images?: string[] }
  | { from: "etsy"; at: string; text: string };

export interface Draft {
  kind: string;
  text: string;
  images?: string[];
}

export interface Pending {
  key: string;
  buyer: string;
  receipt: number;
  item: string;
  variant: string;
  thumb: string;
  chat: ChatLine[];
  draft: Draft;
  /** Why it's waiting, as the order's Next line says it. */
  why: string;
}

export const MEAGAN: Pending = {
  key: "meagan",
  buyer: "Meagan",
  receipt: 4238047463,
  item: "Accountant Christmas Shirt",
  variant: "Crimson · M",
  thumb: shirtCrimson,
  why: "Shipped 2 hours ago with UPS",
  chat: [
    { from: "etsy", at: "Nov 18", text: "Meagan bought Accountant Christmas Shirt · Crimson · M" },
    {
      from: "buyer",
      at: "Nov 18, 4:12 pm",
      text: "Hi! Is there any chance this arrives before the 20th? It's for my sister's office Christmas party 🎄",
    },
    {
      from: "seller",
      at: "Nov 18, 6:30 pm",
      text: "Hi Meagan, thanks for your order! Each shirt is printed to order, so it usually ships in 3 to 5 days, then UPS takes 2 to 4 more. The 20th should be fine, and I'll send you the tracking as soon as it's on its way.",
    },
    { from: "buyer", at: "Nov 18, 6:41 pm", text: "Perfect, thank you so much!" },
    { from: "etsy", at: "Today, 1:04 pm", text: "Marked as shipped · UPS 1Z999AA10123456784" },
  ],
  draft: {
    kind: "Shipped note",
    text: "Hi Meagan,\n\nThanks for your order! It's on its way to you.\n\nTrack it here: ups.com/track?tracknum=1Z999AA10123456784\nTracking number: 1Z999AA10123456784\n\nTracking can take a day or two to show any movement, so don't worry if it's blank at first. If you have any questions, just reply here.\n\nHave a wonderful day,\nJo\nNaturally Inked Studio",
  },
};

export const SARAH: Pending = {
  key: "sarah",
  buyer: "Sarah",
  receipt: 4280011923,
  item: "Retro Camping Tee",
  variant: "Yam · L",
  thumb: shirtYam,
  why: "Printify expects to ship it Dec 19, 2 days after Etsy's ship-by date",
  chat: [
    { from: "etsy", at: "Dec 11", text: "Sarah bought Retro Camping Tee · Yam · L" },
    {
      from: "buyer",
      at: "Dec 11, 9:02 am",
      text: "Hi there, this is a present for my dad. Could you leave the receipt out of the parcel?",
    },
    {
      from: "seller",
      at: "Dec 11, 11:20 am",
      text: "Hi Sarah, of course. The parcel goes straight from the print shop with no prices inside, so it's ready to wrap.",
    },
  ],
  draft: {
    kind: "Ship-by date extended",
    text: "Hi Sarah,\n\nYour order is taking a little longer to make than I expected, so I've moved its ship-by date to Monday, Dec 21. I'll send you the tracking as soon as it's on its way.\n\nI'm sorry about the wait. If the new date doesn't work for you, just reply here.\n\nThank you for your patience,\nJo\nNaturally Inked Studio",
  },
};

/** Ship-by dates Etsy will take for Sarah's order: after Printify's estimate, at most 21 days on. */
export const SHIP_BY = {
  from: "Thu, Dec 17",
  estimate: "Sat, Dec 19",
  choices: ["Sun, Dec 20", "Mon, Dec 21", "Wed, Dec 23"],
  picked: "Mon, Dec 21",
};
