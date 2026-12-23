// Send from your phone: three orders with a message waiting at the end of their timeline (a
// regular order's shipped note, a ship-by extension, a custom order's proof) and the computer
// whose Chrome extension sends it.
import shirtCrimson from "../../assets/template-cards/folded-crimson.jpg";
import shirtIvory from "../../assets/template-cards/folded-ivory.jpg";
import shirtYam from "../../assets/template-cards/folded-yam.jpg";
import petFrenchie from "../../assets/custom-orders/pet-french-bulldog.jpg";
import designA from "../../assets/custom-orders/design-western-gpt-french-bulldog.webp";
import designB from "../../assets/custom-orders/design-western-nb-french-bulldog-v2.webp";

export const SHOP = "Naturally Inked Studio";
export const COMPUTER = "Studio PC";

/** A picture in the timeline: a photo, or a design printed on a shirt (the proof mockup). */
export type Picture = { src: string; on?: string; label: string; design?: boolean };

/** One timeline entry, as the order page's timeline draws it: the buyer, the seller, Etsy, or
 * the app itself. `day` starts a new day heading above it. */
export interface Entry {
  kind: "buyer" | "seller" | "etsy" | "app" | "warning";
  who: string;
  at: string;
  day?: string;
  title?: string;
  text?: string;
  tag?: string;
  pictures?: Picture[];
}

export interface Draft {
  kind: string;
  text: string;
  pictures?: Picture[];
  /** A read-only line above the draft: what else happens when it sends. */
  also?: string;
}

export interface Order {
  receipt: number;
  buyer: string;
  item: string;
  variant: string;
  hero: Picture;
  custom?: boolean;
  timeline: Entry[];
  draft: Draft;
}

export const MEAGAN: Order = {
  receipt: 4238047463,
  buyer: "Meagan",
  item: "Accountant Christmas Shirt",
  variant: "Crimson · M",
  hero: { src: shirtCrimson, label: "Crimson shirt" },
  timeline: [
    { kind: "etsy", who: "Etsy", at: "4:02 pm", day: "Wed, Nov 18", title: "Order placed · Crimson · M" },
    {
      kind: "buyer",
      who: "Meagan",
      at: "4:12 pm",
      text: "Hi! Is there any chance this arrives before the 20th? It's for my sister's office Christmas party.",
    },
    {
      kind: "seller",
      who: "You",
      at: "6:30 pm",
      text: "Hi Meagan, thanks for your order! Each shirt is printed to order, so it usually ships in 3 to 5 days, then UPS takes 2 to 4 more. The 20th should be fine, and I'll send you the tracking as soon as it's on its way.",
    },
    { kind: "buyer", who: "Meagan", at: "6:41 pm", text: "Perfect, thank you so much!" },
    { kind: "etsy", who: "Etsy", at: "1:04 pm", day: "Today", title: "Shipped with UPS · 1Z999AA10123456784" },
  ],
  draft: {
    kind: "Shipped note",
    text: "Hi Meagan,\n\nThanks for your order! It's on its way to you.\n\nTrack it here: ups.com/track?tracknum=1Z999AA10123456784\nTracking number: 1Z999AA10123456784\n\nTracking can take a day or two to show any movement, so don't worry if it's blank at first. If you have any questions, just reply here.\n\nHave a wonderful day,\nJo\nNaturally Inked Studio",
  },
};

export const SHIP_BY = {
  from: "Thu, Dec 17",
  estimate: "Sat, Dec 19",
  choices: ["Sun, Dec 20 (+3 days)", "Mon, Dec 21 (+4 days)", "Wed, Dec 23 (+6 days)"],
  picked: "Mon, Dec 21",
};

export const SARAH: Order = {
  receipt: 4280011923,
  buyer: "Sarah",
  item: "Retro Camping Tee",
  variant: "Yam · L",
  hero: { src: shirtYam, label: "Yam shirt" },
  timeline: [
    { kind: "etsy", who: "Etsy", at: "8:51 am", day: "Fri, Dec 11", title: "Order placed · Yam · L" },
    {
      kind: "buyer",
      who: "Sarah",
      at: "9:02 am",
      text: "Hi there, this is a present for my dad. Could you leave the receipt out of the parcel?",
    },
    {
      kind: "seller",
      who: "You",
      at: "11:20 am",
      text: "Hi Sarah, of course. The parcel goes straight from the print shop with no prices inside, so it's ready to wrap.",
    },
    {
      kind: "warning",
      who: "App",
      at: "9:00 am",
      day: "Today",
      title: "Ship-by date at risk: Printify expects to ship it Sat, Dec 19",
    },
  ],
  draft: {
    kind: "Ship-by date extended",
    also: `Moves Etsy's ship-by date from ${SHIP_BY.from} to ${SHIP_BY.picked} when it sends`,
    text: "Hi Sarah,\n\nYour order is taking a little longer to make than I expected, so I've moved its ship-by date to Monday, Dec 21. I'll send you the tracking as soon as it's on its way.\n\nI'm sorry about the wait. If the new date doesn't work for you, just reply here.\n\nThank you for your patience,\nJo\nNaturally Inked Studio",
  },
};

const PROOF: Picture = { src: designA, on: shirtIvory, label: "Proof 1 on an Ivory shirt" };

export const HANNAH: Order = {
  receipt: 4271093384,
  buyer: "Hannah",
  item: "Western Pet Portrait Tee",
  variant: "Ivory · L",
  hero: PROOF,
  custom: true,
  timeline: [
    { kind: "etsy", who: "Etsy", at: "8:40 pm", day: "Fri, Dec 18", title: "Order placed · Ivory · L · Custom" },
    {
      kind: "buyer",
      who: "Hannah",
      at: "8:47 pm",
      text: "Here's Biscuit! Could you keep his little underbite? It's his best feature.",
      pictures: [{ src: petFrenchie, label: "Biscuit" }],
    },
    { kind: "app", who: "App", at: "8:49 pm", title: "Photo checked: one dog, face clear, good light" },
    {
      kind: "app",
      who: "Design agent",
      at: "10:12 am",
      day: "Today",
      title: "Made 2 candidates for proof 1",
      pictures: [
        { src: designA, label: "Candidate 1", design: true },
        { src: designB, label: "Candidate 2", design: true },
      ],
    },
    { kind: "app", who: "You", at: "10:20 am", title: "Picked candidate 1 for proof 1" },
  ],
  draft: {
    kind: "Proof 1",
    pictures: [PROOF],
    text: "Hi Hannah,\n\nHere's Biscuit's first proof, underbite and all. Let me know if you'd like anything changed, or reply \"approved\" and I'll send it to print.\n\nJo\nNaturally Inked Studio",
  },
};
