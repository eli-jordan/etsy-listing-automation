/** Fixtures for the Custom designs settings directions. Values are the shop's real settings
 * (settings.yaml `custom_designs`) and the shop's default buyer-message templates. */

export type Policy = {
  replyWithinHours: number;
  printAnywayAfterHours: number;
  freeRevisions: number;
  /** US dollars, or null for "a small fee". */
  extraRevisionPrice: number | null;
  processing: { minDays: number; maxDays: number; profileCreated: boolean };
};

export const POLICY: Policy = {
  replyWithinHours: 24,
  printAnywayAfterHours: 48,
  freeRevisions: 2,
  extraRevisionPrice: 5.5,
  processing: { minDays: 3, maxDays: 7, profileCreated: true },
};

export type ProviderOrder = "kittl,kie" | "kie,kittl" | "kittl" | "kie";

export const PROVIDER_ORDERS: { value: ProviderOrder; label: string }[] = [
  { value: "kittl,kie", label: "Kittl, then Kie" },
  { value: "kie,kittl", label: "Kie, then Kittl" },
  { value: "kittl", label: "Kittl only" },
  { value: "kie", label: "Kie only" },
];

export type Kittl = {
  creditsLeft: number;
  renewsOn: string;
  daysToRenewal: number;
  reservePerDay: number;
};

/** 412 credits over 18 days is 22 a day: above the 10 kept, so Kittl goes first. */
export const KITTL_OK: Kittl = { creditsLeft: 412, renewsOn: "21 Dec", daysToRenewal: 18, reservePerDay: 10 };
/** 126 credits over 18 days is 7 a day: below the 10 kept, so Kie goes first. */
export const KITTL_LOW: Kittl = { creditsLeft: 126, renewsOn: "21 Dec", daysToRenewal: 18, reservePerDay: 10 };

export const perDay = (kittl: Kittl) => Math.floor(kittl.creditsLeft / kittl.daysToRenewal);
export const belowReserve = (kittl: Kittl) => perDay(kittl) < kittl.reservePerDay;

export type Kie = { connected: boolean; credits: number | null };
export const KIE_OK: Kie = { connected: true, credits: 1840 };

export type T3Gap = { key: string; message: string; fixable: boolean };
export type T3Project = { id: string; title: string; root: string; atWorkspace: boolean };

export const WORKSPACE_ROOT = "C:\\Users\\Admin\\naturally-inked-studio-workspace";

/** What `t3 project list` would answer: one project rooted at the workspace, others not. */
export const T3_PROJECTS: T3Project[] = [
  {
    id: "ef7e48f0-5199-4a14-9c1e-2b7d0a6c3f15",
    title: "naturally-inked-studio-workspace",
    root: WORKSPACE_ROOT,
    atWorkspace: true,
  },
  {
    id: "3c41d0aa-0b6e-4f7e-8f53-91d2c3e0a7b2",
    title: "etsy-listing-automation",
    root: "C:\\cygwin64\\home\\Admin\\code\\etsy-listing-automation",
    atWorkspace: false,
  },
  {
    id: "a90b7e12-77c4-4b0f-a1de-5f3c2e8d9b04",
    title: "marver",
    root: "C:\\cygwin64\\home\\Admin\\code\\marver",
    atWorkspace: false,
  },
];

export type T3State =
  | { kind: "ready"; project: T3Project }
  | { kind: "gaps"; project: T3Project; gaps: T3Gap[] }
  | { kind: "none" };

export const T3_READY: T3State = { kind: "ready", project: T3_PROJECTS[0] };
export const T3_GAPS: T3State = {
  kind: "gaps",
  project: T3_PROJECTS[0],
  gaps: [
    { key: "skill", message: "No link to the custom-order-design skill yet.", fixable: true },
    { key: "server", message: "Design runs don't know this app's address yet.", fixable: true },
  ],
};
export const T3_NONE: T3State = { kind: "none" };

export type Runs = {
  atOnce: number;
  timeLimitMinutes: number;
  generationsPerRun: number;
  spendPerRun: number;
};
export const RUNS: Runs = { atOnce: 1, timeLimitMinutes: 20, generationsPerRun: 8, spendPerRun: 0.6 };

export type Upscaler = "realesrgan-x4plus" | "realesrgan-x4plus-anime";
export const UPSCALERS: { value: Upscaler; label: string; hint: string }[] = [
  { value: "realesrgan-x4plus", label: "Real-ESRGAN x4plus", hint: "Keeps engraving hatching and stipple." },
  { value: "realesrgan-x4plus-anime", label: "Real-ESRGAN x4plus anime", hint: "Smoother; merges fine lines." },
];

export type PrintFiles = { upscaler: Upscaler; semiTransparentPercent: number };
export const PRINT_FILES: PrintFiles = { upscaler: "realesrgan-x4plus", semiTransparentPercent: 2.5 };

/* ── Buyer messages ─────────────────────────────────────────────────────────── */

export type MessageKind =
  | "photo-request"
  | "proof"
  | "revised-proof"
  | "extra-revised-proof"
  | "extra-revision-price"
  | "reminder"
  | "printing-notice";

export type Message = {
  kind: MessageKind;
  title: string;
  /** When the app drafts it, as a short phrase. */
  when: string;
  file: string;
  body: string;
  edited?: boolean;
};

const file = (kind: MessageKind) => `common-copy/buyer-message-${kind}.md`;

/** In the order a buyer meets them. */
export const MESSAGES: Message[] = [
  {
    kind: "photo-request",
    title: "Photo request",
    when: "The photo check fails",
    file: file("photo-request"),
    body: `Hi {buyer_first_name},

Thank you for your order! I couldn't make a good design from the photo you sent.
In this one, {photo_problem}.

Could you send another? A sharp photo in good light, with the whole face visible and nothing in front of it, works best.

Thanks,
{shop_name}`,
  },
  {
    kind: "proof",
    title: "Proof",
    when: "You send the first proof",
    file: file("proof"),
    edited: true,
    body: `Hi {buyer_first_name},

Here is the proof for your {product} ({colour}, size {size}): the design on its own, and how it looks on the shirt.
I hope {subject_name} likes it!

Reply "approved" and it goes to print, or tell me what you would like changed. Free revisions left: {revisions_left}.

Please reply within {reply_within}.

Thanks,
{shop_name}`,
  },
  {
    kind: "revised-proof",
    title: "Revised proof",
    when: "You send a revision",
    file: file("revised-proof"),
    body: `Hi {buyer_first_name},

Here is the revised design for your {product} ({colour}, size {size}), with the changes you asked for.

Reply "approved" and it goes to print, or tell me what else to change. Free revisions left: {revisions_left}.

Please reply within {reply_within}.

Thanks,
{shop_name}`,
  },
  {
    kind: "extra-revised-proof",
    title: "Revised proof, first extra",
    when: "The first revision past the free ones",
    file: file("extra-revised-proof"),
    body: `Hi {buyer_first_name},

Here is the revised design for your {product} ({colour}, size {size}), with the changes you asked for.

You've used your free revisions, so this one comes at no additional cost, but further revisions will cost extra.

Reply "approved" and it goes to print, or tell me what else to change.

Please reply within {reply_within}.

Thanks,
{shop_name}`,
  },
  {
    kind: "extra-revision-price",
    title: "Extra revision price",
    when: "The buyer asks for another change after that",
    file: file("extra-revision-price"),
    body: `Hi {buyer_first_name},

Thanks for letting me know what you'd like changed. You've had all the included revisions.
Another revision is {extra_revision_price}. I'll send you a custom order on Etsy to pay for it, and I'll start on the change as soon as it's paid.

Thanks,
{shop_name}`,
  },
  {
    kind: "reminder",
    title: "Reminder",
    when: "24 hours pass with no reply",
    file: file("reminder"),
    body: `Hi {buyer_first_name},

Just checking in about the proof for your {product}. There's still time to ask for changes: reply with what you'd like different.

If I don't hear back, I'll print the design as shown.

Thanks,
{shop_name}`,
  },
  {
    kind: "printing-notice",
    title: "Printing notice",
    when: "48 hours pass and the proof prints",
    file: file("printing-notice"),
    body: `Hi {buyer_first_name},

I haven't heard back about the proof, so your {product} is now printing with the design as shown. I'll send tracking as soon as it ships.

Thanks,
{shop_name}`,
  },
];

export const message = (kind: MessageKind) => MESSAGES.find((m) => m.kind === kind)!;

export type Placeholder = { key: string; label: string; sample: string };

/** Friendly names for the chips, and the sample order the preview fills in. */
export const PLACEHOLDERS: Placeholder[] = [
  { key: "buyer_first_name", label: "Buyer's first name", sample: "Sarah" },
  { key: "subject_name", label: "Pet's name", sample: "Maple" },
  { key: "product", label: "Product", sample: "Unisex T-shirt" },
  { key: "colour", label: "Colour", sample: "Natural" },
  { key: "size", label: "Size", sample: "M" },
  { key: "revisions_left", label: "Revisions left", sample: "2" },
  { key: "reply_within", label: "Reply time", sample: "24 hours" },
  { key: "extra_revision_price", label: "Extra revision price", sample: "$5.50" },
  { key: "photo_problem", label: "Photo problem", sample: "half of Maple's face is in shadow" },
  { key: "shop_name", label: "Shop name", sample: "TakeAHikeTees" },
];

export const SAMPLE_ORDER = "Sarah's order · Maple, Unisex T-shirt, Natural, M";

/* ── Common copy, for the clickable prototype ───────────────────────────────── */

export type CopyTarget = "buyer-message" | "description";

export type CopyFile = {
  ref: string;
  title: string;
  summary: string;
  targets: CopyTarget[];
  body: string;
  /** The shop's default text, for Reset to default; only the seeded message files have one. */
  defaultBody?: string;
};

const messageFiles: CopyFile[] = MESSAGES.map((m) => ({
  ref: m.file,
  title: m.title,
  summary: `Drafted when ${m.when.charAt(0).toLowerCase()}${m.when.slice(1)}.`,
  targets: ["buyer-message"],
  body: m.body,
  defaultBody: m.body,
}));

/** What `common-copy/` holds: the seeded message files, a few the seller wrote, and
 * description snippets. */
export const COMMON_COPY: CopyFile[] = [
  ...messageFiles,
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
  },
  {
    ref: "common-copy/buyer-message-photo-request-short.md",
    title: "Photo request, short",
    summary: "A two-line photo request.",
    targets: ["buyer-message"],
    body: `Hi {buyer_first_name}, thanks for your order! In the photo you sent, {photo_problem}. Could you send a sharper one in good light?

{shop_name}`,
  },
  {
    ref: "common-copy/buyer-message-reminder-friendly.md",
    title: "Reminder, friendly",
    summary: "A warmer nudge.",
    targets: ["buyer-message"],
    body: `Hi {buyer_first_name}! Just a friendly nudge about {subject_name}'s design. Happy with it? Reply "approved", or tell me what to change.

If I don't hear back, I'll print it as shown.

{shop_name}`,
  },
  {
    ref: "common-copy/care-instructions.md",
    title: "Care instructions",
    summary: "Wash cold, inside out; tumble dry low.",
    targets: ["description"],
    body: "Wash cold, inside out. Tumble dry low or hang to dry. Don't iron over the print.",
  },
  {
    ref: "common-copy/shipping-times.md",
    title: "Shipping times",
    summary: "Made to order, ships in 3 to 7 business days.",
    targets: ["description"],
    body: "Every shirt is made to order and ships in 3 to 7 business days.",
  },
];

export const DEFAULT_REFS = Object.fromEntries(MESSAGES.map((m) => [m.kind, m.file])) as Record<
  MessageKind,
  string
>;

export type SampleOrder = { id: string; label: string; values: Record<string, string> };

const sampleValues = Object.fromEntries(PLACEHOLDERS.map((p) => [p.key, p.sample]));

/** Two sample orders: one with every value, one without a pet name, to show a line with an
 * empty placeholder left out. */
export const SAMPLE_ORDERS: SampleOrder[] = [
  { id: "sarah", label: "Sarah · Maple", values: sampleValues },
  {
    id: "tom",
    label: "Tom · no pet name",
    values: {
      ...sampleValues,
      buyer_first_name: "Tom",
      subject_name: "",
      colour: "Black",
      size: "L",
      revisions_left: "1",
      photo_problem: "the face is cut off at the top",
    },
  },
];
