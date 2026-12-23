import type { FollowUpRow } from "../api/followUps";
import type {
  CustomOrderPage,
  NextCard,
  NextStep,
  OrderEvent,
  OrderList,
  OrderPage,
  OrderRow,
  StepMessage,
  TimelineEntry,
} from "../api/orders";
import { fakeApi } from "./api";

type CustomPart = CustomOrderPage["custom"];
type Presentation = CustomPart["presentation"];
type DesignTools = Presentation["tools"];

export const NOW = new Date("2026-12-02T15:00:00Z");

/** The orders list the fake server answers from now on: no orders, unless `list` says. */
export function serveOrders(list: Partial<OrderList> = {}) {
  const answer = { orders: [], needs_you: 0, synced_at: null, extension_alert: null, ...list };
  return fakeApi().on("GET", "/api/orders", () => answer);
}

/** What the server says a Next step does about its message: `does`, and its words. */
export function stepMessage(
  does: StepMessage["does"],
  overrides: Partial<StepMessage> = {},
): StepMessage {
  return { does, kind: null, review: null, says: null, error: null, ...overrides };
}

/** A row of the Orders list. Its Next step is what the server would pick for its parts,
 * unless `overrides` names one. */
export function orderRow(overrides: Partial<OrderRow> = {}): OrderRow {
  const row: Omit<OrderRow, "waiting" | "next_step"> = {
    receipt: 4271093384,
    custom: true,
    phase: "custom",
    listing: "Western Pet Portrait Tee",
    ordered_at: "2026-12-01T10:00:00Z",
    buyer_first_name: "Hannah",
    people: { buyer: "Hannah", recipient: "Hannah Webb" },
    variant: "Ivory · L",
    ship_by: "2026-12-09T12:00:00Z",
    shipped_at: null,
    ship_by_risk: null,
    printify_ships_at: null,
    printify_url: "https://printify.com/app/store/123/orders/1?searchKey=123.4",
    answers: { photo: "photo/1.jpg", name: "Biscuit" },
    status: "proof_ready",
    label: "Pick a proof",
    tone: "accent",
    group: "needs_you",
    next: "Pick the design for Hannah's proof",
    photo: "photo/crop.png",
    design: null,
    follow_up: null,
    stages: [
      { name: "Photo", state: "done" },
      { name: "Proof", state: "now" },
      { name: "Buyer approval", state: "todo" },
      { name: "Printing", state: "todo" },
      { name: "Shipped", state: "todo" },
    ],
    ...overrides,
  };
  return {
    ...row,
    waiting: overrides.waiting ?? row.group === "waiting",
    next_step: overrides.next_step ?? rowStep(row),
  };
}

function rowStep(row: Omit<OrderRow, "waiting" | "next_step">): NextStep {
  const followUp = row.follow_up;
  if (!followUp)
    return { kind: "custom", title: row.next, body: "", secondary: [], make_anyway: false };
  return followUpStep({
    ...followUpRow({ buyer_first_name: row.buyer_first_name, label: row.label, next: row.next }),
    ...followUp,
    reply: followUp.reply_action ? REPLY_SHOWN : null,
  });
}

/** Some reply, for a row whose reply needs the seller: the row doesn't carry its words. */
const REPLY_SHOWN: FollowUpRow["reply"] = {
  text: "",
  at: "2026-12-02T14:00:00Z",
  reading: null,
  read_by: null,
  note: null,
  read_error: null,
};

export function orderEvent(
  kind: OrderEvent["kind"],
  payload: OrderEvent["payload"] = {},
  at = "2026-12-02T14:00:00Z",
  id = `${kind}-${at}`,
): OrderEvent {
  return { id, at, kind, payload };
}

/** A timeline entry as the server presents it: from the app unless `overrides` say who. */
export function timelineEntry(
  kind: TimelineEntry["kind"],
  overrides: Partial<TimelineEntry> = {},
  at = "2026-12-02T14:00:00Z",
): TimelineEntry {
  return {
    id: overrides.id ?? `${kind}-${at}`,
    at,
    time_known: true,
    kind,
    who: "App",
    icon: "app",
    at_checkout: false,
    hidden: false,
    versions: [],
    photos: [],
    reading: null,
    ...overrides,
  };
}

export function nextCard(overrides: Partial<NextCard> = {}): NextCard {
  return {
    title: "Pick the design for Hannah's proof",
    body: "Pick a version and check the mockup.",
    primary: { label: "Send proof for approval", does: "etsy", message: "proof" },
    secondary: [
      { label: "Refine design", tool: "design" },
      { label: "Adjust mockup", tool: "mockup" },
    ],
    make_anyway: false,
    ...overrides,
  };
}

/** What the server presents for an order at Pick a proof, with nothing locked. */
export function designTools(overrides: Partial<DesignTools> = {}): DesignTools {
  return {
    edit_pills: true,
    design_lock: null,
    mockup_lock: null,
    can_edit: true,
    can_generate: true,
    can_pick: true,
    revision_line: "Free until the first proof is sent.",
    ...overrides,
  };
}

/** The server's presentation of an order at Pick a proof; `tools` merges into its defaults. */
export function presentation(
  overrides: Partial<Omit<Presentation, "tools">> & { tools?: Partial<DesignTools> } = {},
): Presentation {
  const { tools, ...rest } = overrides;
  return {
    label: "Pick a proof",
    tone: "accent",
    group: "needs_you",
    stage: 1,
    stage_warning: false,
    next: nextCard(),
    version_labels: { v1: "Candidate A", v2: "Candidate B" },
    send_labels: {},
    review_labels: {},
    ...rest,
    tools: designTools(tools),
  };
}

type OrderOverrides = Partial<CustomPart["order"]>;
type Shown = Pick<OrderPage, "label" | "tone" | "group" | "waiting" | "next_step">;
type Shared = Omit<OrderPage, "custom" | "follow_up" | keyof Shown>;
const SHARED: readonly (keyof Shared)[] = [
  "receipt",
  "conversation_id",
  "phase",
  "stages",
  "timeline",
  "conversation_entries",
  "ended",
  "entries",
  "asking",
  "printify_url",
  "people",
  "ship_by",
  "draft",
  "outgoing",
  "delivered",
  "extension",
];

/** Nothing drafted to send, and the extension online. */
const NOT_SENDING = {
  draft: null,
  outgoing: null,
  delivered: [],
  extension: { online: true, seen_at: "2026-12-03T12:00:00Z" },
};

const DUE_TITLES: Record<NonNullable<FollowUpRow["due"]>, string> = {
  "ship-by-extended": "Tell {name} the new ship-by date",
  shipped: "Send {name} the shipped note",
  delivered: "Check in with {name}",
  "review-request": "Ask {name} for a review",
};

/** The Next step the server picks for a follow-up row like `row`, for fixtures only. The list
 * reviews a message due at the order; the page hands it off with nothing `drafted`. */
export function followUpStep(row: FollowUpRow, drafted = true): NextStep {
  const name = row.buyer_first_name ?? "the buyer";
  const step = (kind: NextStep["kind"], title: string, body: string): NextStep => ({
    kind,
    title,
    body,
    secondary: [],
    make_anyway: false,
  });
  if (row.printify_approval_url)
    return {
      ...step("printify_approval", "Approve the order in Printify", row.next),
      primary: { label: "Approve in Printify", does: "printify", url: row.printify_approval_url },
    };
  if (row.due && row.message)
    return {
      ...step("due_message", DUE_TITLES[row.due].replace("{name}", name), row.message),
      primary: { label: "Send on Etsy", does: "etsy" },
      message: drafted
        ? stepMessage("review", { kind: row.due, review: "Review the note" })
        : stepMessage("hand_off", { kind: row.due }),
    };
  if (row.reply_action && row.reply) return step("reply", `Is ${name} happy?`, row.next);
  if (row.can_prepare_review_request) return step("review_request", row.label, row.next);
  return step("standing", row.label, row.next);
}

const ASKING = "What was this message?";

/** The status and Next step the server answers a page made of these parts with; a test may
 * name any of them itself. */
function shown(
  page: Pick<OrderPage, "phase" | "asking" | "custom" | "follow_up" | "draft">,
  given: Partial<Shown>,
): Shown {
  const part = page.phase === "custom" && page.custom ? page.custom.presentation : null;
  const status = part ?? page.follow_up;
  const group = page.asking ? "needs_you" : status.group;
  return {
    label: page.asking ? ASKING : status.label,
    tone: status.tone,
    group,
    waiting: group === "waiting",
    next_step: part ? cardStep(part.next) : followUpStep(page.follow_up, page.draft !== null),
    ...given,
  };
}

/** The custom part's card as its Next step; a message it sends, with nothing drafted, is
 * handed off to Etsy. A test that drafts one names the step's message itself. */
function cardStep(card: NextCard): NextStep {
  const primary = card.primary;
  if (primary?.does === "printify") return { kind: "printify_approval", ...card };
  if (primary?.does !== "etsy") return { kind: "custom", ...card };
  return {
    kind: "custom",
    ...card,
    message: stepMessage("hand_off", { kind: primary.message ?? null }),
  };
}

/** `overrides` parted into the page's own fields and its part's: tests name either flat. */
const SHOWN: readonly (keyof Shown)[] = ["label", "tone", "group", "waiting", "next_step"];

function parted<T extends object>(overrides: Partial<Shared> & T): [Partial<Shared>, T] {
  const shared: Record<string, unknown> = {};
  const part: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(overrides))
    ((SHARED as readonly string[]).includes(key) ? shared : part)[key] = value;
  return [shared as Partial<Shared>, part as T];
}

/** The page's own status fields among `overrides`, taken out. */
function takeShown<T extends object>(overrides: T): [Partial<Shown>, T] {
  const given: Record<string, unknown> = {};
  const rest: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(overrides))
    ((SHOWN as readonly string[]).includes(key) ? given : rest)[key] = value;
  return [given as Partial<Shown>, rest as T];
}

/** A regular order's follow-up part, due to send its shipped note. */
export function followUpRow(overrides: Partial<FollowUpRow> = {}): FollowUpRow {
  return {
    buyer_first_name: "Meagan",
    product: "Accountant Christmas Shirt",
    items: [
      {
        title: "Accountant Christmas Shirt, Funny CPA Tee",
        variant: "Crimson · M",
        quantity: 1,
        listing: "accountant-christmas",
        listing_image_url: "https://i.etsystatic.com/il_570xN.123.jpg",
      },
    ],
    ordered_at: "2026-11-18T23:09:14Z",
    ship_by: null,
    shipped_at: "2026-12-02T13:00:00Z",
    delivered_at: null,
    parcels: [{ number: "1Z999", carrier: "UPS", url: "https://www.ups.com/track?tracknum=1Z999" }],
    standing: "due",
    group: "needs_you",
    label: "Send shipped note",
    tone: "accent",
    next: "Shipped 2 Dec with UPS",
    due: "shipped",
    due_since: "2026-12-02T13:00:00Z",
    message: "Hi Meagan,\n\nYour shirt is on its way!",
    reply: null,
    reply_action: null,
    can_prepare_review_request: false,
    review: null,
    steps: [],
    thread_link: null,
    ...overrides,
  };
}

/** A regular order's page; `overrides` names the page's fields and its follow-up's flat. */
export function regularPage(
  // `ship_by` is the page's here: the follow-up row has a plain date of the same name.
  overrides: Partial<Shared> &
    Partial<Omit<FollowUpRow, "ship_by">> & { next_step?: NextStep } = {},
): OrderPage {
  const { next_step: nextStep, ...flat } = overrides;
  const [shared, row] = parted(flat);
  const page = {
    receipt: 4238047463,
    conversation_id: null,
    phase: "follow_ups" as const,
    stages: [],
    timeline: [],
    conversation_entries: 0,
    ended: false,
    entries: [],
    asking: null,
    printify_url: "https://printify.com/app/store/123/orders/1?searchKey=123.4",
    people: { buyer: "Hannah", recipient: "Hannah Webb" },
    ship_by: null,
    ...NOT_SENDING,
    ...shared,
    custom: null,
    follow_up: followUpRow(row as Partial<FollowUpRow>),
  };
  return { ...page, ...shown(page, nextStep ? { next_step: nextStep } : {}) };
}

type Version = CustomPart["order"]["versions"][number];

/** A version of the order's design, made minutes after the one before it. */
export function version(id: `v${number}`, overrides: Partial<Version> = {}): Version {
  const minute = 8 + 2 * Number(id.slice(1));
  return {
    id,
    model: "nano-banana-2.1",
    made_at: `2026-12-02T14:${String(minute).padStart(2, "0")}:00Z`,
    role: "candidate",
    ...overrides,
  };
}

/** Candidate A and Candidate B, which failed a check. */
export const TWO_VERSIONS = [
  version("v1", { model: "gpt-image-2" }),
  version("v2", { warning: "Stray text in the corner" }),
];

/** Hannah's order with several versions to pick from, `current` of them picked. */
export function choosingPage(
  current: string | null = "v1",
  versions: Version[] = TWO_VERSIONS,
  rest: { tools?: Partial<DesignTools> } & Partial<Omit<CustomPart, "order">> = {},
): CustomOrderPage {
  const { tools, ...custom } = rest;
  const names = versions.map(({ id }, at) => [id, `Candidate ${"ABCDEFGH"[at]}`]);
  const sends = names.map(([id, name]) => [id, `Send ${name} to Hannah`]);
  const labels = Object.fromEntries(sends) as Record<string, string>;
  const label = labels[current ?? ""] ?? "Send proof for approval";
  return orderPage(
    { versions, current_version: current },
    {
      presentation: presentation({
        next: nextCard({ primary: { label, does: "etsy", message: "proof" } }),
        version_labels: Object.fromEntries(names) as Record<string, string>,
        send_labels: labels,
        review_labels: Object.fromEntries(
          names.map(([id, name]) => [id, `Review ${name}`]),
        ) as Record<string, string>,
        ...(tools ? { tools } : {}),
      }),
      ...custom,
    },
  );
}

/** A custom order's page; `rest` names the page's fields and its custom part's flat. */
export function orderPage(
  order: OrderOverrides = {},
  rest: Partial<Shared> &
    Partial<Shown> &
    Partial<Omit<CustomPart, "order">> & { follow_up?: FollowUpRow } = {},
): CustomOrderPage {
  const receipt = order.receipt ?? 4271093384;
  const { follow_up: followUp, ...all } = rest;
  const [given, flat] = takeShown(all);
  const [shared, custom] = parted(flat);
  const page: Omit<CustomOrderPage, keyof Shown> = {
    receipt,
    conversation_id: null,
    phase: "custom",
    stages: [
      { name: "Photo", state: "done" },
      { name: "Proof", state: "now" },
      { name: "Buyer approval", state: "todo" },
      { name: "Printing", state: "todo" },
      { name: "Shipped", state: "todo" },
    ],
    timeline: [],
    conversation_entries: 0,
    ended: false,
    entries: [],
    asking: null,
    printify_url: "https://printify.com/app/store/123/orders/1?searchKey=123.4",
    people: { buyer: "Hannah", recipient: "Hannah Webb" },
    ship_by: null,
    ...NOT_SENDING,
    ...shared,
    custom: {
      order: {
        receipt,
        listing: "Western Pet Portrait Tee",
        ordered_at: "2026-12-01T10:00:00Z",
        buyer_first_name: "Hannah",
        variant: { colour: "Ivory", size: "L" },
        ship_by: "2026-12-09T12:00:00Z",
        answers: { photo: "photo/1.jpg", name: "Biscuit" },
        status: "proof_ready",
        versions: [version("v1", { model: "gpt-image-2" })],
        current_version: "v1",
        mockup: null,
        revisions_used: 0,
        proofs_sent: [],
        photo_problem: null,
        printify_order_id: null,
        printify_order_label: null,
        printify_create_started: null,
        printify_cancel_needed: false,
        parcels: [],
        deadlines: null,
        blocked_reason: null,
        ...order,
      },
      questions: [
        { id: "photo", type: "photo", label: "Photo of your pet" },
        { id: "name", type: "text", label: "Name on shirt" },
      ],
      listing_mockup: { template: "flat-lay-01", position: null },
      colour_slug: "ivory",
      presentation: presentation(),
      change_request: "",
      runs: [],
      thread: null,
      editor: {
        models: [
          { id: "nano-banana-2.1", cost: "0.03" },
          { id: "gpt-image-2", cost: "0.05" },
        ],
        free_revisions: 2,
        max_generations: 8,
        style_reference: false,
      },
      ...custom,
    } as CustomPart,
    follow_up:
      followUp ??
      followUpRow({
        buyer_first_name: "Hannah",
        ordered_at: "2026-12-01T10:00:00Z",
        shipped_at: null,
        parcels: [],
        due: null,
        due_since: null,
        message: null,
      }),
  };
  return { ...page, ...shown(page, given) } as CustomOrderPage;
}
