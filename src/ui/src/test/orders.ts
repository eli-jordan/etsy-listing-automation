import type { NextCard, OrderEvent, OrderPage, OrderRow, TimelineEntry } from "../api/orders";

type Presentation = OrderPage["presentation"];
type DesignTools = Presentation["tools"];

export const NOW = new Date("2026-12-02T15:00:00Z");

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

type OrderOverrides = Partial<OrderPage["order"]>;

export function orderPage(
  order: OrderOverrides = {},
  rest: Partial<Omit<OrderPage, "order">> = {},
): OrderPage {
  const receipt = order.receipt ?? 4271093384;
  return {
    order: {
      schema: 1,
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
      tracking: [],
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
    phase: "custom",
    stages: [
      { name: "Photo", state: "done" },
      { name: "Proof", state: "now" },
      { name: "Buyer approval", state: "todo" },
      { name: "Printing", state: "todo" },
      { name: "Shipped", state: "todo" },
    ],
    timeline: [],
    entries: [],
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
    ...rest,
  } as OrderPage;
}
