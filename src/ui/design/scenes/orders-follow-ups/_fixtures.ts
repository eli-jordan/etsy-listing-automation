// Orders with follow-ups: every Etsy order on one page. Pet photos: Wikimedia Commons (CC BY-SA),
// as in the custom-orders scene; folded shirts from the template cards.
import petCalico from "../../assets/custom-orders/pet-calico-cat.jpg";
import petCat from "../../assets/custom-orders/pet-black-cat-cropped.jpg";
import petCollie from "../../assets/custom-orders/pet-border-collie.jpg";
import petFrenchie from "../../assets/custom-orders/pet-french-bulldog.jpg";
import petGolden from "../../assets/custom-orders/pet-golden-retriever.jpg";
import designMetal from "../../assets/custom-orders/design-metal-gpt-calico-cat.webp";
import shirtBlueJean from "../../assets/template-cards/folded-blue-jean.jpg";
import shirtCrimson from "../../assets/template-cards/folded-crimson.jpg";
import shirtIvory from "../../assets/template-cards/folded-ivory.jpg";
import shirtWhite from "../../assets/template-cards/folded-white.jpg";
import shirtYam from "../../assets/template-cards/folded-yam.jpg";
import type { FollowUpKind, FollowUpRow, FollowUpStep } from "../../../src/api/followUps";
import type { OrderTone } from "../../../src/api/orders";

export const NOW = Date.parse("2026-12-05T15:00:00Z");

export type Group = "needs_you" | "waiting" | "done";

/** A row of the Orders page: a custom order, or a regular one followed up. */
export interface ListRow {
  receipt: number;
  buyer: string;
  placed: string;
  custom: boolean;
  item: string;
  variant: string;
  thumb: string;
  label: string;
  tone: OrderTone;
  next: string;
  shipBy?: string;
  /** A follow-up message due now: the row sends it from the list. */
  send?: FollowUpKind;
  group: Group;
  stars?: number;
}

export const ROWS: ListRow[] = [
  {
    receipt: 4238047463,
    buyer: "Meagan",
    placed: "Nov 18",
    custom: false,
    item: "Accountant Christmas Shirt",
    variant: "Crimson · M",
    thumb: shirtCrimson,
    label: "Send shipped note",
    tone: "accent",
    next: "Shipped 2 hours ago with UPS",
    send: "shipped",
    group: "needs_you",
  },
  {
    receipt: 4271093384,
    buyer: "Hannah",
    placed: "Yesterday",
    custom: true,
    item: "Western Pet Portrait Tee",
    variant: "Ivory · L",
    thumb: petFrenchie,
    label: "Pick a proof",
    tone: "accent",
    next: "Pick the design for Hannah's proof",
    shipBy: "Dec 9",
    group: "needs_you",
  },
  {
    receipt: 4271000004,
    buyer: "Ana",
    placed: "Nov 21",
    custom: false,
    item: "Vintage Bigfoot Tee",
    variant: "Blue Jean · L",
    thumb: shirtBlueJean,
    label: "Not happy",
    tone: "warn",
    next: "“The sleeves are much shorter than I expected…”",
    group: "needs_you",
  },
  {
    receipt: 4270998812,
    buyer: "Luis",
    placed: "Nov 26",
    custom: true,
    item: "Metal Pet Portrait Tee",
    variant: "White · XL",
    thumb: petCalico,
    label: "Send shipped note",
    tone: "accent",
    next: "Shipped today with USPS",
    send: "shipped",
    group: "needs_you",
  },
  {
    receipt: 4271000002,
    buyer: "Priya",
    placed: "Nov 26",
    custom: false,
    item: "Mountain Sunrise Hiking Shirt",
    variant: "Yam · M",
    thumb: shirtYam,
    label: "Send check-in",
    tone: "accent",
    next: "Delivered yesterday",
    send: "delivered",
    group: "needs_you",
  },
  {
    receipt: 4271000003,
    buyer: "Marco",
    placed: "Nov 23",
    custom: false,
    item: "Cat Mom Shirt",
    variant: "Ivory · S",
    thumb: shirtIvory,
    label: "Ask for a review",
    tone: "accent",
    next: "Marco loves it and hasn't reviewed yet",
    send: "review-request",
    group: "needs_you",
  },
  {
    receipt: 4271090551,
    buyer: "Chloe",
    placed: "Dec 2",
    custom: true,
    item: "Metal Pet Portrait Tee",
    variant: "Crimson · M",
    thumb: petCat,
    label: "Proof sent",
    tone: "neutral",
    next: "Waiting for Chloe to approve",
    shipBy: "Dec 11",
    group: "waiting",
  },
  {
    receipt: 4271000005,
    buyer: "Lee",
    placed: "Dec 3",
    custom: false,
    item: "Coffee Then Code Tee",
    variant: "White · L",
    thumb: shirtWhite,
    label: "Waiting to ship",
    tone: "neutral",
    next: "Printify is making it",
    shipBy: "Dec 8",
    group: "waiting",
  },
  {
    receipt: 4271000006,
    buyer: "Jordan",
    placed: "Nov 29",
    custom: false,
    item: "It Works On My Machine Tee",
    variant: "Ivory · XL",
    thumb: shirtIvory,
    label: "On the way",
    tone: "neutral",
    next: "Check-in goes out a day after it's delivered",
    group: "waiting",
  },
  {
    receipt: 4270990012,
    buyer: "Ben",
    placed: "Nov 30",
    custom: true,
    item: "Western Pet Portrait Tee",
    variant: "Yam · L",
    thumb: petGolden,
    label: "In production",
    tone: "busy",
    next: "Printify is making the shirt",
    shipBy: "Dec 7",
    group: "waiting",
  },
  {
    receipt: 4270981144,
    buyer: "Sam",
    placed: "Nov 20",
    custom: false,
    item: "Rubber Duck Debugging Tee",
    variant: "Blue Jean · M",
    thumb: shirtBlueJean,
    label: "Waiting for a reply",
    tone: "neutral",
    next: "Check-in sent Dec 3",
    group: "waiting",
  },
  {
    receipt: 4270960071,
    buyer: "Kim",
    placed: "Nov 14",
    custom: false,
    item: "Retro Sunset Tee",
    variant: "Yam · M",
    thumb: shirtYam,
    label: "Reviewed",
    tone: "ok",
    next: "Left 5 stars on Nov 27",
    stars: 5,
    group: "done",
  },
  {
    receipt: 4270951180,
    buyer: "Rosa",
    placed: "Nov 12",
    custom: true,
    item: "Western Pet Portrait Tee",
    variant: "Ivory · M",
    thumb: petCollie,
    label: "Reviewed",
    tone: "ok",
    next: "Left 5 stars on Nov 28",
    stars: 5,
    group: "done",
  },
  {
    receipt: 4270940032,
    buyer: "Dev",
    placed: "Nov 10",
    custom: false,
    item: "Coffee Then Code Tee",
    variant: "White · S",
    thumb: shirtWhite,
    label: "No reply",
    tone: "neutral",
    next: "No reply to the check-in in 14 days",
    group: "done",
  },
];

export const DONE_TOTAL = 38;

export const SHOP = "Naturally Inked Studio";

function steps(
  states: [FollowUpStep["state"], FollowUpStep["state"], FollowUpStep["state"]],
  notes: [string, string, string],
  at: [string | null, string | null, string | null],
): FollowUpStep[] {
  return [
    { kind: "shipped", title: "Shipped", state: states[0], note: notes[0], at: at[0] },
    { kind: "delivered", title: "Delivered check-in", state: states[1], note: notes[1], at: at[1] },
    { kind: "review-request", title: "Review request", state: states[2], note: notes[2], at: at[2] },
  ];
}

const UPS = {
  number: "1Z999AA10123456784",
  carrier: "UPS",
  url: "https://www.ups.com/track?tracknum=1Z999AA10123456784",
};

/** Meagan's regular order, the shipped note due. */
export const MEAGAN: FollowUpRow = {
  receipt: 4238047463,
  buyer_first_name: "Meagan",
  product: "Accountant Christmas Shirt",
  ordered_at: "2026-11-18T23:09:14Z",
  shipped_at: "2026-12-05T13:00:00Z",
  delivered_at: null,
  parcels: [UPS],
  custom: false,
  group: "needs_you",
  label: "Send shipped note",
  due: "shipped",
  due_since: "2026-12-05T13:00:00Z",
  message:
    "Hi Meagan,\n\nGreat news, your Accountant Christmas Shirt is on its way!\n\nYou can follow it here: https://www.ups.com/track?tracknum=1Z999AA10123456784\n\nIf anything isn't right when it arrives, just message me and I'll sort it out.\n\nThanks so much for your order,\nEli",
  reply: null,
  reply_action: null,
  review: null,
  steps: steps(["now", "todo", "todo"], ["Shipped", "After delivery", "If they're happy"], [
    "2026-12-05T13:00:00Z",
    null,
    null,
  ]),
};

/** Ana's regular order: her reply to the check-in reads unhappy. */
export const ANA: FollowUpRow = {
  receipt: 4271000004,
  buyer_first_name: "Ana",
  product: "Vintage Bigfoot Tee",
  ordered_at: "2026-11-21T08:00:00Z",
  shipped_at: "2026-11-25T10:00:00Z",
  delivered_at: "2026-12-01T16:00:00Z",
  parcels: [UPS],
  custom: false,
  group: "needs_you",
  label: "Not happy",
  due: null,
  due_since: null,
  message: null,
  reply: {
    text: "The print is great but the sleeves are much shorter than I expected. Can I swap it for an XL?",
    at: "2026-12-04T19:00:00Z",
    reading: "unhappy",
    read_by: "ai",
    note: "wants a bigger size",
    read_error: null,
  },
  reply_action: "reply",
  review: null,
  steps: steps(["done", "done", "skipped"], ["Sent", "Sent", "Not while unhappy"], [
    "2026-11-25T10:00:00Z",
    "2026-12-02T16:00:00Z",
    null,
  ]),
};

/** Luis's custom order, shipped today: its follow-ups take over from the proof steps. */
export const LUIS: FollowUpRow = {
  receipt: 4270998812,
  buyer_first_name: "Luis",
  product: "Metal Pet Portrait Tee",
  ordered_at: "2026-11-26T12:00:00Z",
  shipped_at: "2026-12-05T09:00:00Z",
  delivered_at: null,
  parcels: [{ number: "9400111899562537881234", carrier: "USPS", url: null }],
  custom: true,
  group: "needs_you",
  label: "Send shipped note",
  due: "shipped",
  due_since: "2026-12-05T09:00:00Z",
  message:
    "Hi Luis,\n\nGreat news, your Metal Pet Portrait Tee is on its way!\n\nYou can follow it here: https://tools.usps.com/go/TrackConfirmAction?tLabels=9400111899562537881234\n\nIf anything isn't right when it arrives, just message me and I'll sort it out.\n\nThanks so much for your order,\nEli",
  reply: null,
  reply_action: null,
  review: null,
  steps: steps(["now", "todo", "todo"], ["Shipped", "After delivery", "If they're happy"], [
    "2026-12-05T09:00:00Z",
    null,
    null,
  ]),
};

export const LUIS_DESIGN = designMetal;
export const LUIS_PHOTO = petCalico;
export const MEAGAN_SHIRT = shirtCrimson;
export const ANA_SHIRT = shirtBlueJean;

export interface TimelineItem {
  at: string;
  who: "App" | "You" | string;
  title: string;
  detail?: string;
}

export const MEAGAN_TIMELINE: TimelineItem[] = [
  { at: "Today 1:00 pm", who: "App", title: "Shipped with UPS", detail: "1Z999AA10123456784" },
  { at: "Nov 19", who: "App", title: "Sent to Printify" },
  { at: "Nov 18", who: "Meagan", title: "Ordered", detail: "Crimson · M · $24.99" },
];

export const ANA_TIMELINE: TimelineItem[] = [
  {
    at: "Yesterday 7:00 pm",
    who: "Ana",
    title: "Replied to the check-in",
    detail: "Reads as not happy: wants a bigger size",
  },
  { at: "Dec 2", who: "You", title: "Delivered check-in sent" },
  { at: "Dec 1", who: "App", title: "Delivered", detail: "UPS reported it delivered" },
  { at: "Nov 25", who: "You", title: "Shipped note sent" },
  { at: "Nov 25", who: "App", title: "Shipped with UPS", detail: "1Z999AA10123456784" },
  { at: "Nov 21", who: "Ana", title: "Ordered", detail: "Blue Jean · L · $26.99" },
];

export const LUIS_TIMELINE: TimelineItem[] = [
  { at: "Today 9:00 am", who: "App", title: "Shipped with USPS", detail: "9400111899562537881234" },
  { at: "Dec 1", who: "You", title: "Approved in Printify" },
  { at: "Nov 30", who: "Luis", title: "Approved the proof", detail: "“Love it, that's him!”" },
  { at: "Nov 29", who: "You", title: "Proof sent", detail: "Candidate A on White" },
  { at: "Nov 26", who: "Luis", title: "Ordered", detail: "White · XL · photo of Pepper" },
];

/** Marco's regular order, the variants' shared example: delivered, checked in, a happy
 * reply, and the review request due. */
export const MARCO: FollowUpRow = {
  receipt: 4271000003,
  buyer_first_name: "Marco",
  product: "Cat Mom Shirt",
  ordered_at: "2026-11-23T10:12:00Z",
  shipped_at: "2026-11-26T15:40:00Z",
  delivered_at: "2026-12-02T18:05:00Z",
  parcels: [UPS],
  custom: false,
  group: "needs_you",
  label: "Ask for a review",
  due: "review-request",
  due_since: "2026-12-04T09:20:00Z",
  message:
    "That's so good to hear, thank you for letting me know!\n\nIf you have a moment, I'd love it if you could leave a review. Reviews help a small shop like mine a lot, but no worries if you don't have time. You can leave one from your purchases page: https://www.etsy.com/your/purchases\n\nThank you so much for your support,\nEli",
  reply: {
    text: "Got it yesterday and I love it! My daughter won't take it off.",
    at: "2026-12-04T09:20:00Z",
    reading: "happy",
    read_by: "ai",
    note: "says they love it",
    read_error: null,
  },
  reply_action: null,
  review: null,
  steps: steps(["done", "done", "now"], ["Sent", "Sent", "They're happy"], [
    "2026-11-26T16:02:00Z",
    "2026-12-03T18:30:00Z",
    null,
  ]),
};

export const MARCO_ITEM = {
  title: "Cat Mom Shirt, Gift for Her, Cute Cat Lover Tee",
  variant: "Ivory · S",
  price: "$24.99",
  shirt: shirtIvory,
  tracking: "1Z999AA10123456784",
};

export interface JourneyStep {
  at: string;
  who: "Marco" | "You" | "App";
  title: string;
  detail?: string;
  kind: "order" | "parcel" | "sent" | "reply" | "due" | "later";
}

/** Marco's order from purchase to now, oldest first. */
export const MARCO_JOURNEY: JourneyStep[] = [
  { at: "23 Nov", who: "Marco", title: "Ordered", detail: "Cat Mom Shirt · Ivory · S · $24.99", kind: "order" },
  { at: "26 Nov", who: "App", title: "Shipped with UPS", detail: "1Z999AA10123456784", kind: "parcel" },
  { at: "26 Nov", who: "You", title: "Shipped note sent", detail: "Tracking link and number", kind: "sent" },
  { at: "2 Dec", who: "App", title: "Delivered", detail: "Printify reported it delivered", kind: "parcel" },
  { at: "3 Dec", who: "You", title: "Check-in sent", detail: "“…How do you like it?”", kind: "sent" },
  {
    at: "4 Dec",
    who: "Marco",
    title: "Replied",
    detail: "“Got it yesterday and I love it! My daughter won't take it off.”",
    kind: "reply",
  },
];
