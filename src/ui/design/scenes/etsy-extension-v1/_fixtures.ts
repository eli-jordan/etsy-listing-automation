// One custom order's Etsy conversation, as the assist extension sees it. Buyer and receipt are
// invented and match custom-orders/_fixtures.ts (Hannah R., Biscuit, #4271093384).
import design from "../../assets/custom-orders/design-western-gpt-french-bulldog.webp";
import listingSample from "../../assets/custom-orders/design-western-gpt-golden-retriever.webp";
import { shirts } from "../custom-orders-v1/_fixtures";

export type Message = {
  from: "buyer" | "seller";
  time: string;
  text: string;
  images?: string[];
};

export type DayGroup = { date: string; messages: Message[] };

export const order = {
  receipt: "4271093384",
  conversationId: "1489203317",
  buyer: "Hannah R.",
  buyerInitial: "H",
  buyerPlace: "Portland, Oregon",
  listing: "Western Pet Portrait Tee",
  listingTitle: "Custom Western Pet Portrait Tee, Cowboy Dog Shirt from Your Photo",
  variant: "Ivory · L",
  price: "$34.00",
  ordered: "Ordered Nov 30",
  personalization: "No name on the shirt",
  design,
  shirt: shirts.ivory,
  listingDesign: listingSample,
};

export const attachments = [
  { name: `proof-${order.receipt}.png`, kind: "design" as const },
  { name: "mockup-ivory.jpg", kind: "mockup" as const },
];

export const proofText =
  "Hi Hannah, here is the proof for Biscuit's Western Pet Portrait Tee (Ivory, size L). " +
  "The first image is the design, the second shows it on your shirt.\n\n" +
  "If you'd like anything changed, just reply here. You have 2 free revisions. " +
  "If it looks right, reply \"approved\" and it goes to print.";

export const earlier: DayGroup = {
  date: "Mon, Nov 30",
  messages: [
    {
      from: "buyer",
      time: "9:48 AM",
      text: "Hi! Would the western portrait work for a French bulldog? His ears are pretty big.",
    },
    {
      from: "seller",
      time: "10:15 AM",
      text: "Hi Hannah! Big ears look great in this style. Order with your clearest photo of him and I'll send a proof before printing.",
    },
    {
      from: "buyer",
      time: "2:14 PM",
      text: "Just ordered the western tee for my husband's birthday. The photo is Biscuit, our Frenchie. He's going to love it!",
    },
    {
      from: "seller",
      time: "3:02 PM",
      text: "Thanks Hannah! Biscuit has a great face for this style. I'll send you a proof to check before anything prints.",
    },
  ],
};

export const today: DayGroup = {
  date: "Wed, Dec 2",
  messages: [
    { from: "seller", time: "10:41 AM", text: proofText, images: ["design", "mockup"] },
    { from: "buyer", time: "11:26 AM", text: "Love it! Could his ears be a bit darker?" },
  ],
};

export const inbox = [
  { name: "Hannah R.", excerpt: "Love it! Could his ears be a bit darker?", time: "11:26 AM", unread: false, active: true },
  { name: "Marco T.", excerpt: "Can her eyes be greener like the photo?", time: "Yesterday", unread: true },
  { name: "Priya S.", excerpt: "Thank you so much, it arrived today!", time: "Nov 28", unread: false },
];
