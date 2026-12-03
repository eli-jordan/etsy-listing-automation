// The western pet-portrait custom listing (as custom-design-toggle and custom-orders show it),
// its buyer messages, the shop's common copy, and its three samples as sample orders.
import styleRef from "../../assets/custom-orders/ref-western-notext.webp";
import type { MessageKind } from "../../../src/api/listingMessages";

export type { MessageKind };
export type MessageInfo = { kind: MessageKind; title: string; when: string };
export type CopyFile = {
  ref: string;
  title: string;
  summary: string;
  targets: ("buyer-message" | "description")[];
  body: string;
  /** The shop's seeded text, for Reset to default. */
  defaultBody?: string;
  /** Custom listings other than this one whose messages use the file. */
  usedBy: number;
};
export type Source = { kind: "file"; ref: string } | { kind: "listing"; text: string };
export type Placeholder = { key: string; label: string };
export type SampleOrder = { id: string; label: string; values: Record<string, string> };

export const LISTING = "western-pet-portrait";
export const STYLE_REFERENCE = styleRef;
export const STYLE_REFERENCE_FILE = "western-badge.webp";

/** Photo, name on the shirt, badge colour. */
export const QUESTION_COUNT = 3;

export const MESSAGES: MessageInfo[] = [
  { kind: "photo-request", title: "Photo request", when: "The photo check fails" },
  { kind: "proof", title: "Proof", when: "You send the first proof" },
  { kind: "revised-proof", title: "Revised proof", when: "You send a revision" },
  { kind: "extra-revised-proof", title: "Revised proof, first extra", when: "The first revision past the free ones" },
  { kind: "extra-revision-price", title: "Extra revision price", when: "The buyer asks for another change after that" },
  { kind: "reminder", title: "Reminder", when: "24 hours pass with no reply" },
  { kind: "printing-notice", title: "Printing notice", when: "48 hours pass and the proof prints" },
];

const ref = (kind: MessageKind) => `common-copy/buyer-message-${kind}.md`;

export const DEFAULTS = Object.fromEntries(MESSAGES.map((m) => [m.kind, ref(m.kind)])) as Record<
  MessageKind,
  string
>;

/** The shop's seeded templates (core/application/resources), shared by every custom listing
 * that hasn't changed them. */
const SEEDED: Record<MessageKind, string> = {
  "photo-request": `Hi {buyer_first_name},

Thank you for your order! I couldn't make a good design from the photo you sent.
In this one, {photo_problem}.

Could you send another? A sharp photo in good light, with the whole face visible and nothing in front of it, works best.

Thanks,
{shop_name}`,
  proof: `Hi {buyer_first_name},

Here is the proof for your {product} ({colour}, size {size}): the design on its own, and how it looks on the shirt.
I hope {subject_name} likes it!

Reply "approved" and it goes to print, or tell me what you would like changed. Free revisions left: {revisions_left}.

Please reply within {reply_within}.

Thanks,
{shop_name}`,
  "revised-proof": `Hi {buyer_first_name},

Here is the revised design for your {product} ({colour}, size {size}), with the changes you asked for.

Reply "approved" and it goes to print, or tell me what else to change. Free revisions left: {revisions_left}.

Please reply within {reply_within}.

Thanks,
{shop_name}`,
  "extra-revised-proof": `Hi {buyer_first_name},

Here is the revised design for your {product} ({colour}, size {size}), with the changes you asked for.

You've used your free revisions, so this one comes at no additional cost, but further revisions will cost extra.

Reply "approved" and it goes to print, or tell me what else to change.

Please reply within {reply_within}.

Thanks,
{shop_name}`,
  "extra-revision-price": `Hi {buyer_first_name},

Thanks for letting me know what you'd like changed. You've had all the included revisions.
Another revision is {extra_revision_price}. I'll send you a custom order on Etsy to pay for it, and I'll start on the change as soon as it's paid.

Thanks,
{shop_name}`,
  reminder: `Hi {buyer_first_name},

Just checking in about the proof for your {product}. There's still time to ask for changes: reply with what you'd like different.

If I don't hear back, I'll print the design as shown.

Thanks,
{shop_name}`,
  "printing-notice": `Hi {buyer_first_name},

I haven't heard back about the proof, so your {product} is now printing with the design as shown. I'll send tracking as soon as it ships.

Thanks,
{shop_name}`,
};

export const FILES: CopyFile[] = [
  ...MESSAGES.map((m) => ({
    ref: ref(m.kind),
    title: m.title,
    summary: `The shop's ${m.title.toLowerCase()}.`,
    targets: ["buyer-message" as const],
    body: SEEDED[m.kind],
    defaultBody: SEEDED[m.kind],
    usedBy: 5,
  })),
  {
    ref: "common-copy/buyer-message-reminder-friendly.md",
    title: "Reminder, friendly",
    summary: "A warmer nudge that names the pet.",
    targets: ["buyer-message"],
    body: `Hi {buyer_first_name}! Just a friendly nudge about {subject_name}'s design. Happy with it? Reply "approved", or tell me what to change.

If I don't hear back, I'll print it as shown.

{shop_name}`,
    usedBy: 1,
  },
  {
    ref: "common-copy/buyer-message-proof-holiday.md",
    title: "Proof, holiday rush",
    summary: "The proof, with the Christmas cut-off date.",
    targets: ["buyer-message"],
    body: `Hi {buyer_first_name},

Here is the proof for your {product} ({colour}, size {size}). I hope {subject_name} likes it!

Reply "approved" and it goes to print, or tell me what you would like changed. Free revisions left: {revisions_left}.

Please reply within {reply_within}: approved by 14 December, it arrives before Christmas.

Thanks,
{shop_name}`,
    usedBy: 0,
  },
  {
    ref: "common-copy/care-instructions.md",
    title: "Care instructions",
    summary: "Wash cold, inside out; tumble dry low.",
    targets: ["description"],
    body: "Wash cold, inside out. Tumble dry low or hang to dry. Don't iron over the print.",
    usedBy: 0,
  },
  {
    ref: "common-copy/shipping-times.md",
    title: "Shipping times",
    summary: "Made to order, ships in 3 to 7 business days.",
    targets: ["description"],
    body: "Every shirt is made to order and ships in 3 to 7 business days.",
    usedBy: 0,
  },
];

/** The proof written for this design: it names the banner text and the badge finish. */
const PROOF_FOR_THIS_LISTING = `Hi {buyer_first_name},

Here is your western badge proof for the {product} ({colour}, size {size}): the design on its own, and on the shirt.
The banner reads {name}.
I gave the badge a {badge_colour} finish to match the shirt.

Reply "approved" and it goes to print, or tell me what you would like changed. Free revisions left: {revisions_left}.

Please reply within {reply_within}.

Thanks,
{shop_name}`;

export const SOURCES: Record<MessageKind, Source> = {
  ...(Object.fromEntries(MESSAGES.map((m) => [m.kind, { kind: "file", ref: ref(m.kind) }])) as Record<
    MessageKind,
    Source
  >),
  proof: { kind: "listing", text: PROOF_FOR_THIS_LISTING },
  reminder: { kind: "file", ref: "common-copy/buyer-message-reminder-friendly.md" },
};

export const ORDER_PLACEHOLDERS: Placeholder[] = [
  { key: "buyer_first_name", label: "Buyer's first name" },
  { key: "subject_name", label: "Pet's name" },
  { key: "product", label: "Product" },
  { key: "colour", label: "Colour" },
  { key: "size", label: "Size" },
  { key: "revisions_left", label: "Revisions left" },
  { key: "reply_within", label: "Reply time" },
  { key: "extra_revision_price", label: "Extra revision price" },
  { key: "photo_problem", label: "Photo problem" },
  { key: "shop_name", label: "Shop name" },
];

/** What this listing's buyer questions fill (custom.questions[].fills). */
export const QUESTION_PLACEHOLDERS: Placeholder[] = [
  { key: "name", label: "Name on the shirt" },
  { key: "badge_colour", label: "Badge colour" },
];

const shared = {
  product: "Unisex T-shirt",
  reply_within: "24 hours",
  extra_revision_price: "$5.50",
  shop_name: "TakeAHikeTees",
};

/** The listing's three samples, each as the order it stands for. */
export const SAMPLES: SampleOrder[] = [
  {
    id: "golden",
    label: "Golden · BISCUIT",
    values: {
      ...shared,
      buyer_first_name: "Sarah",
      subject_name: "Biscuit",
      colour: "Natural",
      size: "M",
      revisions_left: "2",
      photo_problem: "half of Biscuit's face is in shadow",
      name: "BISCUIT",
      badge_colour: "gold",
    },
  },
  {
    id: "calico",
    label: "Calico · SIR WAFFLES",
    values: {
      ...shared,
      buyer_first_name: "Dana",
      subject_name: "Sir Waffles",
      colour: "Black",
      size: "L",
      revisions_left: "1",
      photo_problem: "the photo is too small to show the fur",
      name: "SIR WAFFLES",
      badge_colour: "copper",
    },
  },
  {
    id: "frenchie",
    label: "Frenchie · no name",
    values: {
      ...shared,
      buyer_first_name: "Tom",
      subject_name: "",
      colour: "Ivory",
      size: "XL",
      revisions_left: "2",
      photo_problem: "the face is cut off at the top",
      name: "",
      badge_colour: "silver",
    },
  },
];
