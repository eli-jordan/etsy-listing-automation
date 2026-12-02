// One custom order's Etsy conversation, as the assist extension sees it. Buyer and receipt are
// invented and match custom-orders/_fixtures.ts (Hannah R., Biscuit, #4271093384).
import design from "../../assets/custom-orders/design-western-gpt-french-bulldog.webp";
import listingSample from "../../assets/custom-orders/design-western-gpt-golden-retriever.webp";
import { byReceipt, shirts } from "../custom-orders/_fixtures";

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
  ordered: "Ordered Dec 1",
  personalization: "No name on the shirt",
  design,
  shirt: shirts.ivory,
  listingDesign: listingSample,
};

export type Convo = typeof order;

const marcoOrder = byReceipt("4270811257");

/** Marco's conversation: his change request, the one the order page shows in Review revision. */
export const marco: Convo = {
  receipt: marcoOrder.receipt,
  conversationId: "1488876542",
  buyer: "Marco T.",
  buyerInitial: "M",
  buyerPlace: "Austin, Texas",
  listing: marcoOrder.listing,
  listingTitle: "Custom Metal Pet Tee, Heavy Metal Cat Shirt from Your Photo",
  variant: marcoOrder.variant,
  price: "$34.00",
  ordered: "Ordered Dec 1",
  personalization: "No name on the shirt",
  design: marcoOrder.candidates[1].image, // revision 0, the proof he saw
  shirt: shirts.crimson,
  listingDesign: byReceipt("4269177730").candidates[0].image,
};

export const attachmentsFor = (o: Convo) => [
  { name: `proof-${o.receipt}.png`, kind: "design" as const },
  { name: `mockup-${o.variant.split(" · ")[0].toLowerCase().replace(" ", "-")}.jpg`, kind: "mockup" as const },
];
export const attachments = attachmentsFor(order);

export const proofText =
  "Hi Hannah, here is the proof for Biscuit's Western Pet Portrait Tee (Ivory, size L). " +
  "The first image is the design, the second shows it on your shirt.\n\n" +
  "If you'd like anything changed, just reply here. You have 2 free revisions. " +
  "If it looks right, reply \"approved\" and it goes to print. Please reply within 24 hours.";

export const earlier: DayGroup = {
  date: "Tue, Dec 1",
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

export const marcoProofText =
  "Hi Marco, here is the proof for your Metal Pet Tee (Crimson, size M). " +
  "The first image is the design, the second shows it on your shirt.\n\n" +
  "If you'd like anything changed, just reply here. You have 2 free revisions. " +
  "If it looks right, reply \"approved\" and it goes to print. Please reply within 24 hours.";

export const marcoThread: DayGroup[] = [
  {
    date: "Tue, Dec 1",
    messages: [
      { from: "buyer", time: "6:40 PM", text: "Just ordered the metal tee. That's Pepper in the photo, she's a calico with bright green eyes!" },
      { from: "seller", time: "7:05 PM", text: "Thanks Marco! Pepper is going to look great in this style. I'll send a proof before anything prints." },
    ],
  },
  {
    date: "Wed, Dec 2",
    messages: [
      { from: "seller", time: "9:12 AM", text: marcoProofText, images: ["design", "mockup"] },
      { from: "buyer", time: "11:02 AM", text: "Can her eyes be greener like the photo?" },
    ],
  },
];

/** The inbox, with the open conversation highlighted. */
export const inboxFor = (o: Convo) => [
  { name: "Hannah R.", excerpt: "Just ordered the western tee for my husband's birthday…", time: "Dec 1", unread: false, active: o.buyer === "Hannah R." },
  { name: "Marco T.", excerpt: "Can her eyes be greener like the photo?", time: "11:02 AM", unread: o.buyer !== "Marco T.", active: o.buyer === "Marco T." },
  { name: "Priya S.", excerpt: "Thank you so much, it arrived today!", time: "Nov 28", unread: false, active: false },
];
