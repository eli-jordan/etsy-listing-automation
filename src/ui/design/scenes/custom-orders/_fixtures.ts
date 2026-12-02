// Custom orders shaped like the Orders page props. Pet photos: Wikimedia Commons (CC BY-SA),
// designs: generated in spike 7. Buyers and receipt numbers are invented.
import petCalico from "../../assets/custom-orders/pet-calico-cat.jpg";
import petCat from "../../assets/custom-orders/pet-black-cat-cropped.jpg";
import petCollie from "../../assets/custom-orders/pet-border-collie.jpg";
import petFrenchie from "../../assets/custom-orders/pet-french-bulldog.jpg";
import petGolden from "../../assets/custom-orders/pet-golden-retriever.jpg";
import metalCalicoGpt from "../../assets/custom-orders/design-metal-gpt-calico-cat.webp";
import metalCalicoNb from "../../assets/custom-orders/design-metal-nb-calico-cat-v2.webp";
import metalCat from "../../assets/custom-orders/design-metal-nb-black-cat-cropped-v2.webp";
import refMetal from "../../assets/custom-orders/ref-metal-notext.webp";
import refWestern from "../../assets/custom-orders/ref-western-notext.webp";
import westernFrenchieGpt from "../../assets/custom-orders/design-western-gpt-french-bulldog.webp";
import westernFrenchieNb from "../../assets/custom-orders/design-western-nb-french-bulldog-v2.webp";
import westernGoldenGpt from "../../assets/custom-orders/design-western-gpt-golden-retriever.webp";
import westernWaffles from "../../assets/custom-orders/design-western-gpt-calico-cat-waffles.webp";
import shirtBlueJean from "../../assets/template-cards/folded-blue-jean.jpg";
import shirtCrimson from "../../assets/template-cards/folded-crimson.jpg";
import shirtIvory from "../../assets/template-cards/folded-ivory.jpg";
import shirtWhite from "../../assets/template-cards/folded-white.jpg";
import shirtYam from "../../assets/template-cards/folded-yam.jpg";
import fenceBay from "../../assets/template-cards/fence-bay.jpg";
import fenceBerry from "../../assets/template-cards/fence-berry.jpg";
import type { MockupChoice, MockupTemplate } from "../../components/_MockupPicker";

/** Seller-facing statuses (order-states.tsx is the spec). Internal states such as
 * photo_check or awaiting_seller fold into these. */
export type OrderState =
  | "needs_photo" // photo check failed, ask the buyer for a new one
  | "review" // candidates ready, seller picks one for the proof
  | "changes" // buyer asked for changes, the edited revision waits for review
  | "question" // buyer asked something, seller answers
  | "printify" // approved, print file uploaded, order on hold in Printify
  | "blocked" // the design agent can't run: T3 Code not running, or no provider credits
  | "generating" // candidates, an edit or the print file are being made
  | "proof_sent" // waiting on the buyer
  | "in_production" // approved in Printify, printing
  | "shipped"
  | "cancelled";

export const STATE_LABEL: Record<OrderState, string> = {
  needs_photo: "Needs a clearer photo",
  review: "Pick a proof",
  changes: "Review revision",
  question: "Buyer asked a question",
  printify: "Approve in Printify",
  blocked: "Blocked",
  generating: "Generating",
  proof_sent: "Proof sent",
  in_production: "In production",
  shipped: "Shipped",
  cancelled: "Cancelled",
};

/** Groups on the Custom orders page, in order. */
export const NEEDS_YOU: OrderState[] = ["needs_photo", "review", "changes", "question", "printify", "blocked"];
export const WAITING: OrderState[] = ["generating", "proof_sent", "in_production"];

export type Candidate = { id: string; model: string; provider: string; image: string; seconds: number; cost: string; flag?: string };

export type Order = {
  receipt: string;
  buyer: string;
  listing: string;
  style: "Western" | "Metal";
  variant: string;
  shirt: string;
  pet: string;
  photo: string;
  text: string | null;
  state: OrderState;
  placed: string;
  shipBy: string;
  revisions: number;
  note: string;
  candidates: Candidate[];
};

export const shirts = { blueJean: shirtBlueJean, crimson: shirtCrimson, ivory: shirtIvory, white: shirtWhite };
export const refs = { western: refWestern, metal: refMetal };

/** The shop's mockup templates as the Mockup Templates page has them (cc1717 garment). */
export const MOCKUP_TEMPLATES: MockupTemplate[] = [
  {
    name: "cc1717-folded",
    kind: "Colour matrix · one photo per colour",
    labels: ["Folded", "Flat lay", "Indoor"],
    box: { x: 177, y: 142, w: 128, h: 162 },
    photos: { White: shirtWhite, Ivory: shirtIvory, Crimson: shirtCrimson, "Blue Jean": shirtBlueJean, Yam: shirtYam },
  },
  {
    name: "cc1717-hanging-on-fence",
    kind: "Colour matrix · Bay and Berry",
    labels: ["Hanging", "Outdoor"],
    box: { x: 172, y: 104, w: 136, h: 172 },
    photos: { Bay: fenceBay, Berry: fenceBerry },
  },
];

/** The colours both custom listings sell. */
export const LISTING_COLOURS = ["White", "Ivory", "Crimson", "Blue Jean"];

/** Each listing's default proof mockup, set on the listing's Custom design tab. */
export const LISTING_MOCKUP: Record<"Western" | "Metal", MockupChoice> = {
  Western: { template: "cc1717-folded", pose: { scale: 1.05, dx: 0, dy: -0.04, rotation: 0 } },
  Metal: { template: "cc1717-folded", pose: { scale: 1, dx: 0, dy: 0, rotation: 0 } },
};

export const colourOf = (o: Order) => o.variant.split(" · ")[0];

export const orders: Order[] = [
  {
    receipt: "4271093384",
    buyer: "Hannah R.",
    listing: "Western Pet Portrait Tee",
    style: "Western",
    variant: "Ivory · L",
    shirt: shirtIvory,
    pet: "French bulldog",
    photo: petFrenchie,
    text: null,
    state: "review",
    placed: "Yesterday",
    shipBy: "Dec 9",
    revisions: 0,
    note: "2 candidates ready",
    candidates: [
      { id: "a", model: "GPT Image 2", provider: "Kie", image: westernFrenchieGpt, seconds: 71, cost: "$0.05" },
      { id: "b", model: "Nano Banana 2.1", provider: "Kie", image: westernFrenchieNb, seconds: 44, cost: "$0.03" },
    ],
  },
  {
    receipt: "4270811257",
    buyer: "Marco T.",
    listing: "Metal Pet Tee",
    style: "Metal",
    variant: "Crimson · M",
    shirt: shirtCrimson,
    pet: "Calico cat",
    photo: petCalico,
    text: null,
    state: "changes",
    placed: "Yesterday",
    shipBy: "Dec 8",
    revisions: 1,
    note: "Revision 1 ready · greener eyes",
    candidates: [
      { id: "a", model: "Nano Banana 2.1", provider: "Kie", image: metalCalicoNb, seconds: 41, cost: "$0.03" },
      { id: "b", model: "GPT Image 2", provider: "Kie", image: metalCalicoGpt, seconds: 66, cost: "$0.05" },
    ],
  },
  {
    receipt: "4270550912",
    buyer: "Priya S.",
    listing: "Western Pet Portrait Tee",
    style: "Western",
    variant: "Blue Jean · XL",
    shirt: shirtBlueJean,
    pet: "Border collie",
    photo: petCollie,
    text: "MAPLE",
    state: "needs_photo",
    placed: "Yesterday",
    shipBy: "Dec 8",
    revisions: 0,
    note: "Photo too dark",
    candidates: [],
  },
  {
    receipt: "4269177730",
    buyer: "Jo W.",
    listing: "Metal Pet Tee",
    style: "Metal",
    variant: "White · S",
    shirt: shirtWhite,
    pet: "Black cat",
    photo: petCat,
    text: null,
    state: "printify",
    placed: "Nov 29",
    shipBy: "Dec 5",
    revisions: 0,
    note: "Approved Nov 30 · on hold",
    candidates: [{ id: "a", model: "Nano Banana 2.1", provider: "Kie", image: metalCat, seconds: 39, cost: "$0.03" }],
  },
  {
    receipt: "4269902218",
    buyer: "Lena K.",
    listing: "Western Pet Portrait Tee",
    style: "Western",
    variant: "Ivory · M",
    shirt: shirtIvory,
    pet: "Golden retriever",
    photo: petGolden,
    text: "SUNNY",
    state: "proof_sent",
    placed: "Nov 30",
    shipBy: "Dec 6",
    revisions: 0,
    note: "Sent 9:41 AM · reminder tomorrow",
    candidates: [{ id: "a", model: "GPT Image 2", provider: "Kie", image: westernGoldenGpt, seconds: 69, cost: "$0.05" }],
  },
  {
    receipt: "4271240006",
    buyer: "Sam D.",
    listing: "Western Pet Portrait Tee",
    style: "Western",
    variant: "White · L",
    shirt: shirtWhite,
    pet: "Calico cat",
    photo: petCalico,
    text: "SIR WAFFLES",
    state: "generating",
    placed: "12 minutes ago",
    shipBy: "Dec 10",
    revisions: 0,
    note: "1 of 2 candidates done",
    candidates: [{ id: "a", model: "GPT Image 2", provider: "Kie", image: westernWaffles, seconds: 70, cost: "$0.05" }],
  },
  {
    receipt: "4266531190",
    buyer: "Ava M.",
    listing: "Western Pet Portrait Tee",
    style: "Western",
    variant: "Blue Jean · M",
    shirt: shirtBlueJean,
    pet: "Golden retriever",
    photo: petGolden,
    text: null,
    state: "shipped",
    placed: "Nov 24",
    shipBy: "Nov 30",
    revisions: 1,
    note: "UPS · in transit",
    candidates: [{ id: "a", model: "GPT Image 2", provider: "Kie", image: westernGoldenGpt, seconds: 69, cost: "$0.05" }],
  },
  {
    receipt: "4271402275",
    buyer: "Noor A.",
    listing: "Metal Pet Tee",
    style: "Metal",
    variant: "White · M",
    shirt: shirtWhite,
    pet: "Border collie",
    photo: petCollie,
    text: null,
    state: "blocked",
    placed: "40 minutes ago",
    shipBy: "Dec 10",
    revisions: 0,
    note: "T3 Code isn't running",
    candidates: [],
  },
];

export const byReceipt = (r: string) => orders.find((o) => o.receipt === r)!;
