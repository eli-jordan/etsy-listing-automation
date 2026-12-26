// Orders for the phone list, shaped as the server's OrderRow. Dates hang off today, since the list
// says "In 3 days". Pet photos: Wikimedia Commons (CC BY-SA), as in the custom-orders scene.
import petCat from "../../assets/custom-orders/pet-black-cat-cropped.jpg";
import petCalico from "../../assets/custom-orders/pet-calico-cat.jpg";
import petCollie from "../../assets/custom-orders/pet-border-collie.jpg";
import petFrenchie from "../../assets/custom-orders/pet-french-bulldog.jpg";
import petGolden from "../../assets/custom-orders/pet-golden-retriever.jpg";
import shirtBigfoot from "../../assets/order-list-refine/shirt-bigfoot.jpg";
import shirtCat from "../../assets/order-list-refine/shirt-cat.jpg";
import shirtCoffee from "../../assets/order-list-refine/shirt-coffee.jpg";
import shirtDuck from "../../assets/order-list-refine/shirt-duck.jpg";
import shirtLedger from "../../assets/order-list-refine/shirt-ledger.jpg";
import shirtSunrise from "../../assets/order-list-refine/shirt-sunrise.jpg";
import type { NextStep, OrderRow, Stage } from "../../../src/api/orders";

const CUSTOM = ["Photo", "Proof", "Buyer approval", "Printing", "Shipped"];
const AFTER = ["Delivered", "Check-in", "Review"];
const REGULAR = ["Ordered", "Shipped", ...AFTER];

function stages(names: string[], at: number, state: Stage["state"] = "now"): Stage[] {
  return names.map((name, i) => ({ name, state: i < at ? "done" : i === at ? state : "todo" }));
}

/** Noon, `days` from today. */
export function day(days: number): string {
  const at = new Date();
  at.setHours(12, 0, 0, 0);
  at.setDate(at.getDate() + days);
  return at.toISOString();
}

type Send = "review" | "wait" | null;

function step(kind: NextStep["kind"], title: string, send: Send, primary?: NextStep["primary"]): NextStep {
  return {
    kind,
    title,
    body: "",
    secondary: [],
    make_anyway: false,
    primary: primary ?? null,
    message: send ? { does: send, kind: "shipped", review: null, says: null, error: null } : null,
  };
}

type Parts = Pick<OrderRow, "receipt" | "custom" | "listing" | "variant" | "label" | "tone" | "group" | "next" | "stages"> & {
  buyer: string;
  recipient?: string;
  shipBy?: number;
  printify?: number;
  shipped?: number;
  risk?: string;
  step: NextStep;
};

function row({ buyer, recipient, shipBy, printify, shipped, risk, step: next_step, ...rest }: Parts): OrderRow {
  return {
    ...rest,
    phase: rest.custom && rest.stages.length === CUSTOM.length ? "custom" : "follow_ups",
    answers: {},
    buyer_first_name: buyer.split(" ")[0]!,
    people: { buyer, recipient: recipient ?? buyer },
    design: null,
    follow_up: null,
    listing_image_url: rest.custom ? null : PICTURE[rest.receipt]!,
    ordered_at: day(-3),
    photo: rest.custom ? "photo/crop.png" : null,
    printify_url: "https://printify.com/app/store/1/orders/1",
    ship_by: shipBy === undefined ? null : day(shipBy),
    printify_ships_at: printify === undefined ? null : day(printify),
    shipped_at: shipped === undefined ? null : day(shipped),
    ship_by_risk: risk ?? null,
    status: null,
    waiting: rest.group === "waiting",
    next_step,
  };
}

export const PICTURE: Record<number, string> = {
  4271093384: petFrenchie,
  4271099120: shirtLedger,
  4271000004: shirtBigfoot,
  4270998812: petCalico,
  4271000002: shirtSunrise,
  4271090551: petCollie,
  4271101733: shirtCat,
  4271000005: shirtCoffee,
  4270990012: petGolden,
  4271000006: shirtDuck,
  4270960071: shirtSunrise,
  4270951180: petCat,
};

export const ORDERS: OrderRow[] = [
  row({
    receipt: 4271093384,
    custom: true,
    buyer: "Hannah Webb",
    listing: "Western Pet Portrait Tee",
    variant: "Ivory · L",
    label: "Pick a proof",
    tone: "accent",
    group: "needs_you",
    next: "Pick the design for Hannah's proof",
    stages: stages(CUSTOM, 1),
    shipBy: 4,
    printify: 3,
    step: step("custom", "Pick the design for Hannah's proof", "review"),
  }),
  row({
    receipt: 4271099120,
    custom: false,
    buyer: "Meagan Cole",
    recipient: "Robert Cole",
    listing: "Accountant Christmas Shirt",
    variant: "Crimson · M",
    label: "Ship-by date at risk",
    tone: "warn",
    group: "needs_you",
    next: "",
    stages: stages(REGULAR, 1),
    shipBy: 1,
    printify: 3,
    risk: `Printify expects to ship it ${shortDay(3)}.`,
    step: step("ship_by", "Ship-by date at risk", null),
  }),
  row({
    receipt: 4271000004,
    custom: false,
    buyer: "Ana Duarte",
    listing: "Vintage Bigfoot Tee",
    variant: "Blue Jean · L",
    label: "Read Ana's reply",
    tone: "warn",
    group: "needs_you",
    next: "“It arrived, thanks! The sleeves are a bit shorter than I expected but the print is…”",
    stages: stages(REGULAR, 3, "warn"),
    shipBy: -9,
    shipped: -11,
    step: step("reply", "Read Ana's reply", null),
  }),
  row({
    receipt: 4270998812,
    custom: true,
    buyer: "Luis Ortega",
    recipient: "Carmen Ortega-Villanueva",
    listing: "Metal Pet Portrait Tee",
    variant: "White · XL",
    label: "Send shipped note",
    tone: "accent",
    group: "needs_you",
    next: `Shipped ${shortDay(-1)} with USPS`,
    stages: stages([...CUSTOM, ...AFTER], 4),
    shipBy: 1,
    shipped: -1,
    step: step("due_message", "Send Luis the shipped note", "review"),
  }),
  row({
    receipt: 4271101733,
    custom: false,
    buyer: "Marco Bianchi",
    listing: "Cat Mom Shirt",
    variant: "Ivory · S",
    label: "Approve in Printify",
    tone: "accent",
    group: "needs_you",
    next: "Approve this order to start production.",
    stages: stages(REGULAR, 1),
    shipBy: 5,
    printify: 4,
    step: step("printify_approval", "Approve the order in Printify", null, {
      label: "Approve in Printify",
      does: "printify",
      url: "https://printify.com/app/store/1/orders/1",
    }),
  }),
  row({
    receipt: 4271000002,
    custom: false,
    buyer: "Priya Raman",
    listing: "Mountain Sunrise Hiking Shirt",
    variant: "Yam · M",
    label: "Send check-in",
    tone: "accent",
    group: "needs_you",
    next: `Delivered ${shortDay(-1)}`,
    stages: stages(REGULAR, 3),
    shipBy: -4,
    shipped: -5,
    step: step("due_message", "Check in with Priya", "review"),
  }),
  row({
    receipt: 4271090551,
    custom: true,
    buyer: "Chloe Martin",
    listing: "Metal Pet Portrait Tee",
    variant: "Crimson · M",
    label: "Proof sent",
    tone: "neutral",
    group: "waiting",
    next: "Waiting for Chloe to reply",
    stages: stages(CUSTOM, 2),
    shipBy: 6,
    printify: 5,
    step: step("custom", "Waiting for Chloe to reply", null),
  }),
  row({
    receipt: 4270990012,
    custom: true,
    buyer: "Ben Achebe",
    listing: "Western Pet Portrait Tee",
    variant: "Yam · L",
    label: "In production",
    tone: "neutral",
    group: "waiting",
    next: "In production",
    stages: stages(CUSTOM, 3),
    shipBy: 3,
    printify: 1,
    step: step("custom", "In production", null),
  }),
  row({
    receipt: 4271000006,
    custom: false,
    buyer: "Jordan Pike",
    listing: "Rubber Duck Debugging Tee",
    variant: "Ivory · XL",
    label: "On the way",
    tone: "neutral",
    group: "waiting",
    next: `Shipped ${shortDay(-2)} with UPS`,
    stages: stages(REGULAR, 2),
    shipBy: 0,
    shipped: -2,
    step: step("standing", "On the way", null),
  }),
  row({
    receipt: 4270960071,
    custom: false,
    buyer: "Kim Tran",
    listing: "Mountain Sunrise Hiking Shirt",
    variant: "Yam · M",
    label: "Reviewed",
    tone: "ok",
    group: "done",
    next: `Left 5 stars on ${shortDay(-3)}`,
    stages: stages(REGULAR, 5),
    shipBy: -18,
    shipped: -20,
    step: step("standing", "Reviewed", null),
  }),
  row({
    receipt: 4270951180,
    custom: true,
    buyer: "Noor Haddad",
    listing: "Western Pet Portrait Tee",
    variant: "Ivory · 2XL",
    label: "Happy",
    tone: "ok",
    group: "done",
    next: "Noor is happy",
    stages: stages([...CUSTOM, ...AFTER], 8),
    shipBy: -14,
    shipped: -15,
    step: step("standing", "Happy", null),
  }),
];

export function shortDay(days: number): string {
  const at = new Date(day(days));
  return `${at.getDate()} ${at.toLocaleDateString("en-GB", { month: "short" })}`;
}
