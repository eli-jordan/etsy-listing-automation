import type { FollowUpRow } from "../api/followUps";
import type {
  CustomOrderPage,
  NextCard,
  OrderEvent,
  OrderList,
  OrderPage,
  OrderRow,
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

export function orderRow(overrides: Partial<OrderRow> = {}): OrderRow {
  return {
    receipt: 4271093384,
    custom: true,
    phase: "custom",
    listing: "Western Pet Portrait Tee",
    ordered_at: "2026-12-01T10:00:00Z",
    buyer_first_name: "Hannah",
    variant: "Ivory · L",
    ship_by: "2026-12-09T12:00:00Z",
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
}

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
    ...rest,
    tools: designTools(tools),
  };
}

type OrderOverrides = Partial<CustomPart["order"]>;
type Shared = Omit<OrderPage, "custom" | "follow_up">;
const SHARED: readonly (keyof Shared)[] = [
  "receipt",
  "conversation_id",
  "phase",
  "stages",
  "timeline",
  "ended",
  "entries",
  "asking",
];

/** `overrides` parted into the page's own fields and its part's: tests name either flat. */
function parted<T extends object>(overrides: Partial<Shared> & T): [Partial<Shared>, T] {
  const shared: Record<string, unknown> = {};
  const part: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(overrides))
    ((SHARED as readonly string[]).includes(key) ? shared : part)[key] = value;
  return [shared as Partial<Shared>, part as T];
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
export function regularPage(overrides: Partial<Shared> & Partial<FollowUpRow> = {}): OrderPage {
  const [shared, row] = parted(overrides);
  return {
    receipt: 4238047463,
    conversation_id: null,
    phase: "follow_ups",
    stages: [],
    timeline: [],
    ended: false,
    entries: [],
    asking: null,
    ...shared,
    custom: null,
    follow_up: followUpRow(row),
  };
}

/** A custom order's page; `rest` names the page's fields and its custom part's flat. */
export function orderPage(
  order: OrderOverrides = {},
  rest: Partial<Shared> & Partial<Omit<CustomPart, "order">> & { follow_up?: FollowUpRow } = {},
): CustomOrderPage {
  const receipt = order.receipt ?? 4271093384;
  const { follow_up: followUp, ...flat } = rest;
  const [shared, custom] = parted(flat);
  return {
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
    ended: false,
    entries: [],
    asking: null,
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
        versions: [
          { id: "v1", model: "gpt-image-2", made_at: "2026-12-02T14:10:00Z", role: "candidate" },
          {
            id: "v2",
            model: "nano-banana-2.1",
            made_at: "2026-12-02T14:12:00Z",
            role: "candidate",
            warning: "Stray text in the corner",
          },
        ],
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
}
