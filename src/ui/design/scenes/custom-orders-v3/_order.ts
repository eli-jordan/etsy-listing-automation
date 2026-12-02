// What the unified order page knows about one order: where it is in the lifecycle, the
// design versions, the timeline (Etsy messages, how each was classified, what the app did),
// and the next step. Shaped like the order page's props; buyers and times are invented and
// agree with _fixtures.ts and etsy-extension/_fixtures.ts.
import { byReceipt, refs, type Order, type OrderState } from "./_fixtures";

/** The five stages every order moves through. The stepper and the status agree. */
export const STAGES = ["Photo", "Proof", "Buyer approval", "Printing", "Shipped"] as const;

export const STAGE_OF: Record<OrderState, number> = {
  needs_photo: 0,
  generating: 1,
  review: 1,
  changes: 1,
  blocked: 1,
  question: 2,
  proof_sent: 2,
  printify: 3,
  in_production: 3,
  shipped: 4,
  cancelled: 0,
};

export type Version = {
  id: string;
  label: string;
  image: string;
  model: string;
  made: string;
  /** sent: the buyer saw it. picked: going into the next proof. */
  role?: "sent" | "picked" | "final";
  /** Only failures show; passing checks stay out of the way. */
  warning?: string;
};

export type Classification = "changes" | "approval" | "question" | "note";
export const CLASS_LABEL: Record<Classification, string> = {
  changes: "Changes requested",
  approval: "Approval",
  question: "Question",
  note: "Note, no reply needed",
};

export type Event =
  | { kind: "buyer" | "seller"; day: string; time: string; text: string; images?: string[]; classified?: Classification; action?: string; preOrder?: boolean }
  | { kind: "app"; day: string; time: string; title: string; detail?: string; images?: string[] }
  | { kind: "warn"; day: string; time: string; title: string; detail?: string }
  | { kind: "order"; day: string; time: string; title: string; detail: string };

export type Primary = { label: string; tool: ToolId; icon: "send" | "printify" | "photo" | "reminder" | "track" | "wait" };
export type ToolId = "design" | "mockup" | "conversation" | "etsy" | "printify";

export type Detail = {
  order: Order;
  buyerFirst: string;
  versions: Version[];
  /** The version the page shows and the proof uses. */
  currentId: string | null;
  events: Event[];
  next: { title: string; body: string; primary?: Primary; secondary?: { label: string; tool: ToolId }[] };
  /** The Etsy tool's job in this state. */
  etsy: { mode: "proof" | "photo" | "reminder" | "none"; message: string };
  printify?: { id: string; status: string; provider: string; file: string };
  /** Where each tool opens by default in variant C. */
  defaultTool: ToolId | "overview";
  /** Reminder and auto-print dates while waiting on the buyer. */
  waiting?: { reminder: string; autoPrint: string };
};

const proof = (o: Order, first: string, rev: number, extra = "") =>
  `Hi ${first}, here is ${rev === 0 ? "the proof" : `revision ${rev}`} for your ${o.listing} (${o.variant.replace(" · ", ", size ")}). ` +
  `The first image is the design, the second shows it on your shirt.${extra}\n\n` +
  `If you'd like anything changed, just reply here. You have ${2 - rev} free revision${2 - rev === 1 ? "" : "s"} left. ` +
  `If it looks right, reply "approved" and it goes to print.`;

const hannah = byReceipt("4271093384");
const marco = byReceipt("4270811257");
const priya = byReceipt("4270550912");
const jo = byReceipt("4269177730");
const lena = byReceipt("4269902218");
const sam = byReceipt("4271240006");
const ava = byReceipt("4266531190");

export const details: Detail[] = [
  {
    order: hannah,
    buyerFirst: "Hannah",
    versions: [
      { id: "a", label: "Candidate A", image: hannah.candidates[0].image, model: "GPT Image 2", made: "Dec 1, 2:17 PM" },
      { id: "b", label: "Candidate B", image: hannah.candidates[1].image, model: "Nano Banana 2.1", made: "Dec 1, 2:16 PM" },
    ],
    currentId: "a",
    events: [
      { kind: "buyer", day: "Tue, Dec 1", time: "9:48 AM", preOrder: true, text: "Hi! Would the western portrait work for a French bulldog? His ears are pretty big.", classified: "question", action: "Sent before the order. You answered it on Etsy." },
      { kind: "seller", day: "Tue, Dec 1", time: "10:15 AM", text: "Hi Hannah! Big ears look great in this style. Order with your clearest photo of him and I'll send a proof before printing." },
      { kind: "order", day: "Tue, Dec 1", time: "2:12 PM", title: "Order placed", detail: "Ivory · L · 1 photo · no name on the shirt" },
      { kind: "app", day: "Tue, Dec 1", time: "2:13 PM", title: "Photo checked and cropped to the dog" },
      { kind: "buyer", day: "Tue, Dec 1", time: "2:14 PM", text: "Just ordered the western tee for my husband's birthday. The photo is Biscuit, our Frenchie. He's going to love it!", classified: "note", action: "Pet name Biscuit added to the order notes." },
      { kind: "app", day: "Tue, Dec 1", time: "2:17 PM", title: "2 candidates generated", detail: "GPT Image 2 and Nano Banana 2.1 · $0.08", images: [hannah.candidates[0].image, hannah.candidates[1].image] },
      { kind: "seller", day: "Tue, Dec 1", time: "3:02 PM", text: "Thanks Hannah! Biscuit has a great face for this style. I'll send you a proof to check before anything prints." },
    ],
    next: {
      title: "Pick the design for Hannah's proof",
      body: "Two candidates are ready. Pick one, check the mockup, then send the proof on Etsy.",
      primary: { label: "Send proof for approval", tool: "etsy", icon: "send" },
      secondary: [
        { label: "Refine design", tool: "design" },
        { label: "Adjust mockup", tool: "mockup" },
      ],
    },
    etsy: { mode: "proof", message: proof(hannah, "Hannah", 0) },
    defaultTool: "design",
  },
  {
    order: lena,
    buyerFirst: "Lena",
    versions: [{ id: "a", label: "Revision 0", image: lena.candidates[0].image, model: "GPT Image 2", made: "Nov 30, 10:05 AM", role: "sent" }],
    currentId: "a",
    events: [
      { kind: "order", day: "Mon, Nov 30", time: "10:02 AM", title: "Order placed", detail: "Ivory · M · 1 photo · name on the shirt: SUNNY" },
      { kind: "app", day: "Mon, Nov 30", time: "10:03 AM", title: "Photo checked and cropped to the dog" },
      { kind: "app", day: "Mon, Nov 30", time: "10:05 AM", title: "2 candidates generated", detail: "GPT Image 2 and Nano Banana 2.1 · $0.08" },
      { kind: "app", day: "Tue, Dec 1", time: "9:40 AM", title: "You picked GPT Image 2", detail: "Mockup: cc1717-folded · Ivory" },
      { kind: "seller", day: "Tue, Dec 1", time: "9:41 AM", text: proof(lena, "Lena", 0), images: ["design", "mockup"] },
    ],
    next: {
      title: "Waiting for Lena to reply",
      body: "Proof sent yesterday at 9:41 AM. If she doesn't reply, the app drafts a reminder on Dec 3 and prints this proof on Dec 5, as the listing says.",
      primary: { label: "Send a reminder now", tool: "etsy", icon: "reminder" },
      secondary: [{ label: "Open conversation", tool: "conversation" }],
    },
    etsy: {
      mode: "reminder",
      message: "Hi Lena, just checking you saw the proof for Sunny's shirt. Reply \"approved\" and it goes to print, or tell me what to change. If I don't hear back by Dec 5 I'll print it as shown so it ships on time.",
    },
    defaultTool: "conversation",
    waiting: { reminder: "Dec 3, 9:41 AM", autoPrint: "Dec 5" },
  },
  {
    order: marco,
    buyerFirst: "Marco",
    versions: [
      { id: "r0", label: "Revision 0", image: marco.candidates[1].image, model: "GPT Image 2", made: "Dec 1, 6:42 PM", role: "sent" },
      { id: "r1", label: "Revision 1", image: marco.candidates[0].image, model: "Nano Banana 2.1 edit", made: "Dec 2, 11:07 AM" },
    ],
    currentId: "r1",
    events: [
      { kind: "order", day: "Tue, Dec 1", time: "6:38 PM", title: "Order placed", detail: "Crimson · M · 1 photo · no name on the shirt" },
      { kind: "app", day: "Tue, Dec 1", time: "6:39 PM", title: "Photo checked and cropped to the cat" },
      { kind: "buyer", day: "Tue, Dec 1", time: "6:40 PM", text: "Just ordered the metal tee. That's Pepper in the photo, she's a calico with bright green eyes!", classified: "note", action: "“Calico, bright green eyes” added to the design notes." },
      { kind: "app", day: "Tue, Dec 1", time: "6:42 PM", title: "2 candidates generated", detail: "GPT Image 2 and Nano Banana 2.1 · $0.08" },
      { kind: "seller", day: "Tue, Dec 1", time: "7:05 PM", text: "Thanks Marco! Pepper is going to look great in this style. I'll send a proof before anything prints." },
      { kind: "seller", day: "Wed, Dec 2", time: "9:12 AM", text: proof(marco, "Marco", 0), images: ["design", "mockup"] },
      { kind: "buyer", day: "Wed, Dec 2", time: "11:02 AM", text: "Can her eyes be greener like the photo?", classified: "changes", action: "Revision 0 edited with this note: revision 1 is ready to review." },
      { kind: "app", day: "Wed, Dec 2", time: "11:07 AM", title: "Revision 1 generated", detail: "Nano Banana 2.1 edit of revision 0 · 41 s · $0.03", images: [marco.candidates[0].image] },
    ],
    next: {
      title: "Check revision 1, then send it to Marco",
      body: "Marco asked for greener eyes. Revision 1 is an edit of the proof he saw. Sending it uses 1 of his 2 free revisions.",
      primary: { label: "Send revision 1 for approval", tool: "etsy", icon: "send" },
      secondary: [
        { label: "Edit again", tool: "design" },
        { label: "Open conversation", tool: "conversation" },
      ],
    },
    etsy: { mode: "proof", message: proof(marco, "Marco", 1, " Her eyes are now the green from your photo.") },
    defaultTool: "design",
  },
  {
    order: priya,
    buyerFirst: "Priya",
    versions: [],
    currentId: null,
    events: [
      { kind: "order", day: "Tue, Dec 1", time: "4:20 PM", title: "Order placed", detail: "Blue Jean · XL · 1 photo · name on the shirt: MAPLE" },
      { kind: "warn", day: "Tue, Dec 1", time: "4:21 PM", title: "Photo check failed: too dark", detail: "Half of Maple's face is in shadow, so her markings can't be matched. Nothing was generated; a message asking for a brighter photo is drafted." },
    ],
    next: {
      title: "Ask Priya for a brighter photo of Maple",
      body: "Half of Maple's face is in shadow, so the app didn't generate anything. Send the drafted message, or generate anyway if you think the photo is good enough.",
      primary: { label: "Ask for a new photo", tool: "etsy", icon: "photo" },
      secondary: [{ label: "Generate anyway", tool: "design" }],
    },
    etsy: {
      mode: "photo",
      message:
        "Hi Priya, thank you for your order! Maple's photo is a little dark, and half of her face is in shadow, so I can't match her markings. Could you reply with a brighter photo, ideally near a window in daylight? A phone photo is perfect.\n\nAs soon as it arrives we'll start on your design and send you a proof to approve.",
    },
    defaultTool: "overview",
  },
  {
    order: jo,
    buyerFirst: "Jo",
    versions: [{ id: "a", label: "Revision 0", image: jo.candidates[0].image, model: "Nano Banana 2.1", made: "Nov 29, 1:40 PM", role: "final" }],
    currentId: "a",
    events: [
      { kind: "order", day: "Sun, Nov 29", time: "1:36 PM", title: "Order placed", detail: "White · S · 1 photo · no name on the shirt" },
      { kind: "app", day: "Sun, Nov 29", time: "1:37 PM", title: "Photo checked and cropped to the cat" },
      { kind: "app", day: "Sun, Nov 29", time: "1:40 PM", title: "2 candidates generated", detail: "Nano Banana 2.1 picked" },
      { kind: "seller", day: "Sun, Nov 29", time: "5:02 PM", text: proof(jo, "Jo", 0), images: ["design", "mockup"] },
      { kind: "buyer", day: "Mon, Nov 30", time: "4:12 PM", text: "Love it, go ahead!", classified: "approval", action: "Print file prepared and sent to Printify." },
      { kind: "app", day: "Mon, Nov 30", time: "4:14 PM", title: "Print file ready", detail: "Upscaled to 4096 px, background removed, fits the 12 × 14.5 in print area" },
      { kind: "app", day: "Mon, Nov 30", time: "4:15 PM", title: "Printify order created, on hold", detail: "#6748F2C1 · Monster Digital, from the garment profile" },
    ],
    next: {
      title: "Approve the order in Printify",
      body: "Jo approved the proof. The print file is uploaded and the Printify order is on hold until you approve it there, like every other order.",
      primary: { label: "Open in Printify", tool: "printify", icon: "printify" },
      secondary: [{ label: "Open conversation", tool: "conversation" }],
    },
    etsy: { mode: "none", message: "" },
    printify: { id: "#6748F2C1", status: "On hold, waiting for your approval", provider: "Monster Digital (garment profile: cc1717)", file: "print-4269177730.png · 4096 × 4955 px" },
    defaultTool: "printify",
  },
  {
    order: sam,
    buyerFirst: "Sam",
    versions: [{ id: "a", label: "Candidate A", image: sam.candidates[0].image, model: "GPT Image 2", made: "Dec 2, 11:16 AM" }],
    currentId: "a",
    events: [
      { kind: "order", day: "Wed, Dec 2", time: "11:13 AM", title: "Order placed", detail: "White · L · 1 photo · name on the shirt: SIR WAFFLES" },
      { kind: "app", day: "Wed, Dec 2", time: "11:14 AM", title: "Photo checked and cropped to the cat" },
      { kind: "app", day: "Wed, Dec 2", time: "11:16 AM", title: "Candidate A generated", detail: "GPT Image 2 · Nano Banana 2.1 still running" },
    ],
    next: {
      title: "Generating candidates",
      body: "1 of 2 done. The order moves to Pick a proof when both are ready, usually within a few minutes.",
      primary: { label: "Generating…", tool: "design", icon: "wait" },
    },
    etsy: { mode: "none", message: "" },
    defaultTool: "design",
  },
  {
    order: ava,
    buyerFirst: "Ava",
    versions: [{ id: "r1", label: "Revision 1", image: ava.candidates[0].image, model: "GPT Image 2", made: "Nov 25", role: "final" }],
    currentId: "r1",
    events: [
      { kind: "order", day: "Tue, Nov 24", time: "8:20 PM", title: "Order placed", detail: "Blue Jean · M · 1 photo · no name on the shirt" },
      { kind: "seller", day: "Wed, Nov 25", time: "9:00 AM", text: "Hi Ava, here is the proof for your Western Pet Portrait Tee…", images: ["design", "mockup"] },
      { kind: "buyer", day: "Wed, Nov 25", time: "12:30 PM", text: "Could the hat be a bit smaller?", classified: "changes", action: "Revision 1 generated." },
      { kind: "buyer", day: "Wed, Nov 25", time: "6:05 PM", text: "Perfect, thank you!", classified: "approval", action: "Print file sent to Printify." },
      { kind: "app", day: "Thu, Nov 26", time: "9:30 AM", title: "Approved in Printify, in production" },
      { kind: "app", day: "Sun, Nov 29", time: "3:10 PM", title: "Shipped with UPS", detail: "Tracking sent to Etsy · 1Z 999 AA1 01 2345 6784" },
    ],
    next: { title: "Shipped", body: "UPS, in transit. Etsy completes the order when it's delivered.", primary: { label: "Track on UPS", tool: "printify", icon: "track" } },
    etsy: { mode: "none", message: "" },
    printify: { id: "#6731AB07", status: "Shipped Nov 29 · UPS in transit", provider: "Monster Digital (garment profile: cc1717)", file: "print-4266531190.png · 4096 × 4955 px" },
    defaultTool: "overview",
  },
];

export const detailOf = (receipt: string) => details.find((d) => d.order.receipt === receipt) ?? details[0];

export const styleRef = (o: Order) => (o.style === "Western" ? refs.western : refs.metal);

/** The listing's prompt as this order filled it in. The design tool edits a per-order copy. */
export function promptFor(d: Detail) {
  const o = d.order;
  const subject = o.pet.toLowerCase();
  const name = o.text ? `Letter the name "${o.text}" in the banner, spelled exactly.` : "No text anywhere in the design.";
  return o.style === "Western"
    ? `A vintage western portrait of the ${subject} in the photo, wearing a cowboy hat and bandana, inside a rope frame with desert sunset rays, in the style of the reference. Keep the pet's real markings and eye colour. ${name} Flat magenta (#FF00FF) background.`
    : `A heavy metal band shirt illustration of the ${subject} in the photo, inside a gothic arch with roses and lightning, in the style of the reference. Keep the pet's real coat colours. ${name} Flat magenta (#FF00FF) background.`;
}
