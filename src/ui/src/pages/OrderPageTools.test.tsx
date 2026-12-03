import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as calibrator from "../api/calibrator";
import * as ordersApi from "../api/orders";
import type { OrderPage as Page, OrderRun, OrderStreamEvent } from "../api/orders";
import type { EventStreamOptions } from "../api/sse";
import * as settingsApi from "../api/workspaceSettings";
import { createLiveRenderer } from "./editor/positions/liveRenderer";
import { NOW, orderEvent, orderPage, presentation, timelineEntry } from "../test/orders";
import type { TemplateSummary } from "../types";
import { OrderPage } from "./OrderPage";

// jsdom has no WebGL; the Mockup dialog's picker previews through it.
vi.mock("./editor/positions/liveRenderer", () => ({ createLiveRenderer: vi.fn() }));

/**
 * The order page's tools (interactions, *Design editor*, *Mockup*, *Timeline*): the Edit
 * pills and the Next card's tool buttons open the dialogs, and "Not right?" re-runs a buyer
 * message's classification.
 */

const RECEIPT = 4271093384;
const LINK = "https://app.t3.codes/threads/abc/mcp%3A7a1c";
const T3_DOWN = {
  cause: "t3_not_running",
  detail: "T3 Code isn't running.",
  resume: "generating",
} as NonNullable<Page["order"]["blocked_reason"]>;

let stream: EventStreamOptions<OrderStreamEvent> | null = null;

function renderOrder(page: Page = orderPage()) {
  vi.mocked(ordersApi.getOrder).mockResolvedValue(page);
  return render(
    <MemoryRouter initialEntries={[`/orders/${page.order.receipt}`]}>
      <Routes>
        <Route path="/orders/:receipt" element={<OrderPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

function run(over: Partial<OrderRun> = {}): OrderRun {
  return {
    id: `${RECEIPT}-3`,
    receipt: RECEIPT,
    job: "edit",
    notes: "",
    state: "running",
    queued_at: "2026-12-02T14:30:00Z",
    started_at: "2026-12-02T14:30:30Z",
    ended_at: null,
    thread_id: null,
    link: null,
    versions: [],
    log: [],
    photo_problem: null,
    messages: [],
    resumed_at: null,
    ...over,
  } as OrderRun;
}

type Tools = Partial<Page["presentation"]["tools"]>;

/** Marco's order at Review revision: revision 0 sent, the buyer asked for greener eyes. The
 * server presents the versions' names, the reading of the request and the tools (`tools`). */
function revision(over: Parameters<typeof orderPage>[0] = {}, tools: Tools = {}): Page {
  return orderPage(
    {
      buyer_first_name: "Marco",
      variant: { colour: "Crimson", size: "M" },
      status: "awaiting_review",
      versions: [
        { id: "v1", model: "nano-banana-2.1", made_at: "2026-12-01T12:00:00Z", role: "sent" },
        { id: "v2", model: "nano-banana-2.1", made_at: "2026-12-02T14:00:00Z", role: "candidate" },
      ],
      current_version: "v2",
      proofs_sent: [{ at: "2026-12-01T13:00:00Z", version: "v1" }],
      ...over,
    },
    {
      entries: [
        timelineEntry(
          "buyer_message",
          { who: "Marco", icon: "buyer", message: "Just ordered! That's Pepper." },
          "2026-12-01T11:00:00Z",
        ),
        timelineEntry(
          "buyer_message",
          {
            id: "ask",
            who: "Marco",
            icon: "buyer",
            message: "Can her eyes be greener like the photo?",
            reading: { classification: "changes", action: null },
          },
          "2026-12-02T12:00:00Z",
        ),
      ],
      change_request: "Can her eyes be greener like the photo?",
      presentation: presentation({
        label: "Review revision",
        version_labels: { v1: "Revision 0", v2: "Revision 1", v3: "Revision 2" },
        tools: { revision_line: "Sending the result uses revision 1 of 2 free.", ...tools },
      }),
    },
  );
}

async function openDesignEditor(page: Page = revision()) {
  renderOrder(page);
  await userEvent.click(await screen.findByRole("button", { name: "Edit design" }));
  return screen.getByRole("dialog", { name: "Design editor" });
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
  vi.spyOn(ordersApi, "getOrder");
  vi.spyOn(ordersApi, "openOrderEvents").mockImplementation((_receipt, options) => {
    stream = options;
    return { close: vi.fn() };
  });
  vi.mocked(createLiveRenderer).mockReturnValue(null);
  vi.spyOn(calibrator, "listTemplates").mockResolvedValue(TEMPLATES);
  vi.spyOn(settingsApi, "getSettings").mockResolvedValue({
    template_positions: { scale: { min: 0.8, max: 1.1 }, offset: 0.1, rotation: 15 },
  } as unknown as settingsApi.WorkspaceSettings);
});

afterEach(() => {
  stream = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the Edit pills", () => {
  it("open the Design editor and the Mockup dialogs, which Done closes", async () => {
    renderOrder();

    await userEvent.click(await screen.findByRole("button", { name: "Edit design" }));
    const editor = screen.getByRole("dialog", { name: "Design editor" });
    expect(within(editor).getByText("#4271093384 · Hannah · Ivory · L")).toBeInTheDocument();
    await userEvent.click(within(editor).getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Edit mockup" }));
    expect(screen.getByRole("dialog", { name: "Mockup" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("moves focus into the dialog it opens", async () => {
    renderOrder();

    await userEvent.click(await screen.findByRole("button", { name: "Edit design" }));

    const editor = screen.getByRole("dialog", { name: "Design editor" });
    expect(within(editor).getByRole("button", { name: "Close" })).toHaveFocus();
  });

  it("are hidden once the server says the design is settled", async () => {
    renderOrder(
      orderPage(
        { status: "on_hold_in_printify" },
        { presentation: presentation({ tools: { edit_pills: false } }) },
      ),
    );

    await screen.findByRole("region", { name: "Design" });
    expect(screen.queryByRole("button", { name: "Edit design" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit mockup" })).not.toBeInTheDocument();
  });
});

describe("the Next card's tools", () => {
  it.each([
    ["Refine design", "Design editor"],
    ["Adjust mockup", "Mockup"],
  ])("%s opens the %s", async (tool, dialog) => {
    renderOrder();

    const card = await screen.findByRole("region", { name: "Next step" });
    await userEvent.click(within(card).getByRole("button", { name: tool }));

    expect(screen.getByRole("dialog", { name: dialog })).toBeInTheDocument();
  });

  it("Generate anyway opens the Design editor on Generate new", async () => {
    const page = orderPage(
      { status: "needs_photo", versions: [], current_version: null },
      { presentation: presentation({ tools: { can_edit: false } }) },
    );
    page.presentation.next.secondary = [{ label: "Generate anyway", tool: "design" }];
    renderOrder(page);

    await userEvent.click(await screen.findByRole("button", { name: "Generate anyway" }));

    const editor = screen.getByRole("dialog", { name: "Design editor" });
    expect(within(editor).getByRole("radio", { name: "Generate new" })).toBeChecked();
    expect(within(editor).getByRole("radio", { name: /^Edit/ })).toBeDisabled();
  });
});

describe("the Design editor", () => {
  it("shows the buyer's photo, the listing's style reference and what the buyer said", async () => {
    const page = revision();
    page.editor.style_reference = true;
    const editor = await openDesignEditor(page);

    expect(within(editor).getByRole("img", { name: "The buyer's photo" })).toHaveAttribute(
      "src",
      `/api/orders/${RECEIPT}/images/photo/1.jpg/file`,
    );
    expect(
      within(editor).getByRole("img", { name: "The listing's style reference" }),
    ).toHaveAttribute("src", `/api/orders/${RECEIPT}/style-reference`);
    expect(within(editor).getByRole("link", { name: "set on the listing" })).toHaveAttribute(
      "href",
      "/listings/Western%20Pet%20Portrait%20Tee",
    );
    expect(within(editor).getByText("What Marco said")).toBeInTheDocument();
    expect(within(editor).getByText("Just ordered! That's Pepper.")).toBeInTheDocument();
    expect(within(editor).getByText("Name on shirt: Biscuit")).toBeInTheDocument();
  });

  it("says when the listing has no style reference", async () => {
    const editor = await openDesignEditor();

    expect(within(editor).queryByRole("img", { name: "The listing's style reference" })).toBeNull();
    expect(within(editor).getByText("No style reference yet")).toBeInTheDocument();
  });

  it("starts on an edit of the current version with the buyer's change request as notes", async () => {
    const editor = await openDesignEditor();

    expect(within(editor).getByRole("radio", { name: "Edit Revision 1" })).toBeChecked();
    expect(within(editor).getByLabelText("Notes for the agent")).toHaveValue(
      "Can her eyes be greener like the photo?",
    );
    expect(within(editor).getByRole("checkbox", { name: /Nano Banana 2\.1/ })).toBeChecked();
    expect(within(editor).getByRole("checkbox", { name: /GPT Image 2/ })).not.toBeChecked();
    expect(within(editor).getByLabelText("Generations")).toHaveValue(2);
    expect(
      within(editor).getByText("At most $0.06. A failed check is regenerated within this."),
    ).toBeInTheDocument();
  });

  it("prices the budget by the dearest model ticked", async () => {
    const editor = await openDesignEditor();

    await userEvent.click(within(editor).getByRole("radio", { name: "Generate new" }));

    expect(within(editor).getByRole("checkbox", { name: /GPT Image 2/ })).toBeChecked();
    expect(within(editor).getByLabelText("Generations")).toHaveValue(4);
    expect(within(editor).getByText(/^At most \$0\.20\./)).toBeInTheDocument();
  });

  it("runs the design agent with the job, notes, models and budget, then shows it working", async () => {
    const queued = revision({ status: "generating" }, { can_edit: false, can_generate: false });
    queued.runs = [run({ state: "queued", started_at: null })];
    const start = vi
      .spyOn(ordersApi, "startDesignRun")
      .mockResolvedValue({ kind: "done", page: queued });
    const editor = await openDesignEditor();

    await userEvent.click(within(editor).getByRole("button", { name: "Run design agent" }));

    expect(start).toHaveBeenCalledWith(RECEIPT, {
      job: "edit",
      notes: "Can her eyes be greener like the photo?",
      models: ["nano-banana-2.1"],
      budget: { max_generations: 2, max_spend: "0.06" },
    });
    const working = await within(editor).findByRole("status", { name: "Design agent working" });
    expect(working).toHaveTextContent("Waiting to start");
    expect(within(editor).queryByRole("button", { name: "Run design agent" })).toBeNull();
  });

  it("follows the run's steps on the order's stream, then shows the new version current", async () => {
    const working = revision({ status: "generating" });
    working.runs = [run()];
    const editor = await openDesignEditor(working);
    expect(
      await within(editor).findByRole("status", { name: "Design agent working" }),
    ).toHaveTextContent("Starting");

    const stepped = revision({ status: "generating" });
    stepped.runs = [
      run({ log: [{ at: "2026-12-02T14:31:00Z", text: "Editing with Nano Banana 2.1" }] }),
    ];
    vi.mocked(ordersApi.getOrder).mockResolvedValue(stepped);
    act(() =>
      stream?.onEvent({ ...orderEvent("app", { run: `${RECEIPT}-3`, step: "x" }), seq: 3 }),
    );
    expect(await within(editor).findByText("Editing with Nano Banana 2.1")).toBeInTheDocument();

    const done = revision({
      versions: [
        ...revision().order.versions,
        { id: "v3", model: "nano-banana-2.1", made_at: "2026-12-02T14:35:00Z", role: "candidate" },
      ],
      current_version: "v3",
    });
    done.runs = [run({ state: "finished", versions: ["v3"] })];
    vi.mocked(ordersApi.getOrder).mockResolvedValue(done);
    act(() => stream?.onEvent({ ...orderEvent("status", {}), seq: 4 }));

    await waitFor(() =>
      expect(within(editor).queryByRole("status", { name: "Design agent working" })).toBeNull(),
    );
    expect(within(editor).getByRole("img", { name: "Revision 2" })).toBeInTheDocument();
    expect(within(editor).getByRole("button", { name: "Run design agent" })).toBeEnabled();
  });

  it("says why the order refused the run", async () => {
    vi.spyOn(ordersApi, "startDesignRun").mockResolvedValue({
      kind: "refused",
      message: "the listing doesn't allow gpt-image-2",
    });
    const editor = await openDesignEditor();

    await userEvent.click(within(editor).getByRole("button", { name: "Run design agent" }));

    expect(await within(editor).findByRole("alert")).toHaveTextContent(
      "the listing doesn't allow gpt-image-2",
    );
  });

  it("opens the skill in T3 Code to work on it, and links the session", async () => {
    const opened = revision();
    opened.runs = [run({ state: "interactive", link: LINK, thread_id: "mcp:7a1c" })];
    const session = vi
      .spyOn(ordersApi, "startDesignSession")
      .mockResolvedValue({ kind: "done", page: opened });
    const editor = await openDesignEditor();

    await userEvent.click(
      within(editor).getByRole("button", { name: "Work on this with an agent" }),
    );

    expect(session).toHaveBeenCalledWith(RECEIPT, expect.objectContaining({ job: "edit" }));
    expect(
      await within(editor).findByText(/Opened a design session for #4271093384 in T3 Code/),
    ).toBeInTheDocument();
    expect(within(editor).getByRole("link", { name: "Open in T3 Code" })).toHaveAttribute(
      "href",
      LINK,
    );
  });

  it("says when T3 Code could not open the session", async () => {
    vi.spyOn(ordersApi, "startDesignSession").mockResolvedValue({
      kind: "refused",
      message: "No running T3 Code server was found. Start T3 Code, then retry.",
    });
    const editor = await openDesignEditor();

    await userEvent.click(
      within(editor).getByRole("button", { name: "Work on this with an agent" }),
    );

    expect(await within(editor).findByRole("alert")).toHaveTextContent("Start T3 Code");
  });

  it("counts revisions in its footer as the server words it", async () => {
    const line = "Sending the result uses revision 3, the first past the 2 free, at no extra cost.";
    const editor = await openDesignEditor(revision({ revisions_used: 2 }, { revision_line: line }));

    expect(within(editor).getByText(line)).toBeInTheDocument();
  });

  it("is locked with the reason the server gives", async () => {
    const reason =
      "T3 Code isn't running, so the design agent can't start. Start T3 Code, then retry the order.";
    const locked = { design_lock: reason, can_edit: false, can_generate: false };
    const editor = await openDesignEditor(
      revision({ status: "blocked", blocked_reason: T3_DOWN }, locked),
    );

    expect(within(editor).getByText(reason)).toBeInTheDocument();
    expect(within(editor).getByRole("button", { name: "Run design agent" })).toBeDisabled();
    expect(
      within(editor).getByRole("button", { name: "Work on this with an agent" }),
    ).toBeDisabled();
  });

  it("locks when the buyer approves while it is open", async () => {
    const editor = await openDesignEditor();

    const approved = revision(
      { status: "approved" },
      {
        design_lock:
          "Locked: the buyer approved this design. A new design would need a new approval.",
        can_edit: false,
        can_generate: false,
      },
    );
    vi.mocked(ordersApi.getOrder).mockResolvedValue(approved);
    act(() => stream?.onEvent({ ...orderEvent("status", {}), seq: 3 }));

    expect(
      await within(editor).findByText(
        "Locked: the buyer approved this design. A new design would need a new approval.",
      ),
    ).toBeInTheDocument();
    expect(within(editor).getByRole("button", { name: "Run design agent" })).toBeDisabled();
  });
});

const TEMPLATES = [
  {
    name: "flat-lay-01",
    kind: "colour-matrix",
    colours: ["ivory", "crimson"],
    photos: [
      { colour: "ivory", file: "mockup-templates/flat-lay-01/ivory.png" },
      { colour: "crimson", file: "mockup-templates/flat-lay-01/crimson.png" },
    ],
    has_config: true,
    labels: [],
    status: "calibrated",
    status_reason: null,
    width: 480,
    height: 576,
    renderer: "photo-warp",
  },
  {
    name: "porch",
    kind: "colour-matrix",
    colours: ["ivory"],
    photos: [{ colour: "ivory", file: "mockup-templates/porch/ivory.png" }],
    has_config: true,
    labels: [],
    status: "calibrated",
    status_reason: null,
    width: 480,
    height: 576,
    renderer: "photo-warp",
  },
] as TemplateSummary[];

describe("the Mockup dialog", () => {
  async function openMockup(page: Page = orderPage()) {
    renderOrder(page);
    await userEvent.click(await screen.findByRole("button", { name: "Edit mockup" }));
    const dialog = screen.getByRole("dialog", { name: "Mockup" });
    await within(dialog).findByText("porch", { selector: ".loc-tmpl__name" });
    return dialog;
  }

  it("previews the current design on the listing's mockup in the ordered colour", async () => {
    const dialog = await openMockup();

    await waitFor(() => {
      const img = dialog.querySelector(".preview-stage img");
      const url = new URL(img?.getAttribute("src") ?? "", window.location.origin);
      expect(url.searchParams.get("design")).toBe(`orders/${RECEIPT}/versions/v1.png`);
      expect(url.searchParams.get("template")).toBe("flat-lay-01");
      expect(url.searchParams.get("colour")).toBe("ivory");
    });
    expect(within(dialog).getByText("Listing default")).toBeInTheDocument();
  });

  it("saves a template for this order, and resets to the listing's", async () => {
    const own = orderPage({ mockup: { template: "porch", position: null } });
    const set = vi
      .spyOn(ordersApi, "setOrderMockup")
      .mockResolvedValueOnce({ kind: "done", page: own })
      .mockResolvedValueOnce({ kind: "done", page: orderPage() });
    const dialog = await openMockup();

    const porch = within(dialog).getByText("porch", { selector: ".loc-tmpl__name" });
    fireEvent.click(porch.closest(".loc-tmpl")?.querySelector(".loc-tmpl__head") as Element);
    const row = within(porch.closest(".loc-tmpl") as HTMLElement);
    await userEvent.click(row.getByRole("button", { name: "Use for this order" }));
    expect(set).toHaveBeenLastCalledWith(RECEIPT, { template: "porch", position: null });
    expect(await within(dialog).findByText("This order")).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("button", { name: "Reset to listing" }));
    expect(set).toHaveBeenLastCalledWith(RECEIPT, null);
  });

  it("keeps the seller's choice while it saves, and sends a second change after the first", async () => {
    let land: (answer: ordersApi.OrderActionResult) => void = () => {};
    const set = vi
      .spyOn(ordersApi, "setOrderMockup")
      .mockImplementationOnce(() => new Promise((resolve) => (land = resolve)))
      .mockResolvedValueOnce({ kind: "done", page: orderPage() });
    const dialog = await openMockup();

    const porch = within(dialog).getByText("porch", { selector: ".loc-tmpl__name" });
    fireEvent.click(porch.closest(".loc-tmpl")?.querySelector(".loc-tmpl__head") as Element);
    const row = within(porch.closest(".loc-tmpl") as HTMLElement);
    await userEvent.click(row.getByRole("button", { name: "Use for this order" }));
    expect(await within(dialog).findByText("This order")).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("button", { name: "Reset to listing" }));
    expect(set).toHaveBeenCalledTimes(1);
    expect(within(dialog).getByText("Listing default")).toBeInTheDocument();

    land({ kind: "done", page: orderPage({ mockup: { template: "porch", position: null } }) });
    await waitFor(() => expect(set).toHaveBeenCalledTimes(2));
    expect(set).toHaveBeenLastCalledWith(RECEIPT, null);
    expect(within(dialog).getByText("Listing default")).toBeInTheDocument();
  });

  it("is locked with the reason the server gives", async () => {
    const reason = "Locked while the order is blocked: start T3 Code, then retry the order.";
    const page = orderPage(
      { status: "blocked", blocked_reason: T3_DOWN },
      { presentation: presentation({ tools: { mockup_lock: reason } }) },
    );
    renderOrder(page);
    await screen.findByRole("region", { name: "Design" });
    await userEvent.click(screen.getByRole("button", { name: "Edit mockup" }));

    expect(
      within(screen.getByRole("dialog", { name: "Mockup" })).getByText(reason),
    ).toBeInTheDocument();
  });
});

describe("Not right?", () => {
  it("re-runs a buyer message as the seller says once they confirm", async () => {
    const page = revision();
    const rerun = revision(
      {},
      // The server appends the re-run naming the message; the chip shows the latest.
    );
    rerun.entries = [
      ...page.entries.map((e) =>
        e.id === "ask"
          ? { ...e, reading: { classification: "question" as const, action: null } }
          : e,
      ),
      timelineEntry("app", { title: "Re-run as Question." }, "2026-12-02T14:50:00Z"),
    ];
    const reclassify = vi
      .spyOn(ordersApi, "reclassifyMessage")
      .mockResolvedValue({ kind: "done", page: rerun });
    renderOrder(page);
    const message = (await screen.findByText("Can her eyes be greener like the photo?")).closest(
      "li",
    );
    const item = within(message as HTMLElement);
    expect(item.getByText("Changes requested")).toBeInTheDocument();

    await userEvent.click(item.getByRole("button", { name: "Not right?" }));
    await userEvent.click(item.getByRole("menuitem", { name: "Mark as question" }));
    expect(
      item.getByText(/Re-run as question: the order updates when you confirm\./),
    ).toBeInTheDocument();
    expect(reclassify).not.toHaveBeenCalled();
    await userEvent.click(item.getByRole("button", { name: "Confirm" }));

    expect(reclassify).toHaveBeenCalledWith(RECEIPT, "ask", "question");
    await waitFor(() => expect(item.getByText("Question")).toBeInTheDocument());
    expect(screen.getByText("Re-run as Question.")).toBeInTheDocument();
  });

  it("can be cancelled before it changes anything", async () => {
    const reclassify = vi.spyOn(ordersApi, "reclassifyMessage");
    renderOrder(revision());
    const message = (await screen.findByText("Can her eyes be greener like the photo?")).closest(
      "li",
    );
    const item = within(message as HTMLElement);

    await userEvent.click(item.getByRole("button", { name: "Not right?" }));
    expect(item.getAllByRole("menuitem").map((m) => m.textContent)).toEqual([
      "Mark as approval",
      "Mark as question",
      "Mark as note, no reply needed",
    ]);
    await userEvent.click(item.getByRole("menuitem", { name: "Mark as approval" }));
    await userEvent.click(item.getByRole("button", { name: "Cancel" }));

    expect(reclassify).not.toHaveBeenCalled();
    expect(item.getByText("Changes requested")).toBeInTheDocument();
  });

  it("is only on a classified buyer message", async () => {
    renderOrder(revision());

    await screen.findByText("Just ordered! That's Pepper.");
    expect(screen.getAllByRole("button", { name: "Not right?" })).toHaveLength(1);
  });
});
