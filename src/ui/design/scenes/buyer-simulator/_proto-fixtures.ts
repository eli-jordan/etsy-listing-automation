// State shapes and starting data for the clickable buyer-simulator prototype. Images reuse the
// custom-orders assets; buyers and the 9000000000-range receipts are invented.
import petCalico from "../../assets/custom-orders/pet-calico-cat.jpg";
import petFrenchie from "../../assets/custom-orders/pet-french-bulldog.jpg";
import metalCalicoGpt from "../../assets/custom-orders/design-metal-gpt-calico-cat.webp";
import metalCalicoNb from "../../assets/custom-orders/design-metal-nb-calico-cat-v2.webp";
import westernFrenchieGpt from "../../assets/custom-orders/design-western-gpt-french-bulldog.webp";
import westernFrenchieNb from "../../assets/custom-orders/design-western-nb-french-bulldog-v2.webp";
import westernGoldenGpt from "../../assets/custom-orders/design-western-gpt-golden-retriever.webp";
import { shirts } from "../custom-orders/_fixtures";

export type Status =
  | "photo_check"
  | "needs_photo"
  | "generating"
  | "awaiting_review"
  | "proof_ready"
  | "proof_sent"
  | "reading"
  | "question"
  | "changes_requested"
  | "reminder_ready"
  | "reminder_sent"
  | "approved"
  | "on_hold_in_printify";

export type Listing = {
  id: string;
  title: string;
  price: string;
  colours: string[];
  shirt: string;
  sample: string;
  /** Proof design per revision (the last one repeats). */
  designs: string[];
  /** The buyer photo a purchase attaches. */
  photo: string;
  petName: string;
};

export type Msg = { from: "buyer" | "seller"; time: string; text: string; images?: string[]; checkout?: boolean };

export type SimConvo = {
  id: string;
  receipt: string;
  buyer: string;
  initial: string;
  place: string;
  listing: Listing;
  colour: string;
  size: string;
  pet: string;
  hasPhoto: boolean;
  status: Status;
  revision: number;
  unread: boolean;
  draft: string;
  inserted: boolean;
  messages: Msg[];
};

export const LISTINGS: Listing[] = [
  {
    id: "western",
    title: "Custom Western Pet Portrait Tee",
    price: "$34.00",
    colours: ["Ivory", "White"],
    shirt: shirts.ivory,
    sample: westernGoldenGpt,
    designs: [westernFrenchieGpt, westernFrenchieNb],
    photo: petFrenchie,
    petName: "Biscuit",
  },
  {
    id: "metal",
    title: "Custom Metal Pet Tee",
    price: "$34.00",
    colours: ["Crimson", "Blue Jean"],
    shirt: shirts.crimson,
    sample: metalCalicoGpt,
    designs: [metalCalicoGpt, metalCalicoNb],
    photo: petCalico,
    petName: "Pepper",
  },
];

export const SEED: SimConvo[] = [
  {
    id: "jess",
    receipt: "9000000001",
    buyer: "Jess L.",
    initial: "J",
    place: "Bristol, United Kingdom",
    listing: LISTINGS[1],
    colour: "Crimson",
    size: "S",
    pet: "Pepper",
    hasPhoto: true,
    status: "proof_sent",
    revision: 0,
    unread: false,
    draft: "",
    inserted: false,
    messages: [
      { from: "buyer", time: "9:02 AM", text: "Pepper is a calico with bright green eyes, hope the photo works!", images: ["photo"] },
      {
        from: "seller",
        time: "11:40 AM",
        text: "Hi Jess, here is the proof for Pepper's Custom Metal Pet Tee (Crimson, size S). The first image is the design, the second shows it on your shirt.\n\nIf you'd like anything changed, just reply here. You have 2 free revisions.",
        images: ["design", "mockup"],
      },
    ],
  },
];
