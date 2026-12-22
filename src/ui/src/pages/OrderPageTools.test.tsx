import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeCalibrator } from "../test/calibrator";
import type { CustomOrderPage as Page, OrderRun } from "../api/orders";
import { refusal } from "../test/api";
import { answerOrder, fakeOrderPage, renderOrderPage } from "../test/orderPage";
import { serveSettings } from "../test/settings";
import { createLiveRenderer } from "./editor/positions/liveRenderer";
import {
  choosingPage,
  nextCard,
  orderEvent,
  orderPage,
  presentation,
  timelineEntry,
} from "../test/orders";
import type { TemplateSummary } from "../types";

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
} as NonNullable<Page["custom"]["order"]["blocked_reason"]>;

const stream = fakeOrderPage();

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

type Tools = Partial<Page["custom"]["presentation"]["tools"]>;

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
  const server = renderOrderPage(page);
  await userEvent.click(await screen.findByRole("button", { name: "Edit design" }));
  return { editor: screen.getByRole("dialog", { name: "Design editor" }), server };
}

beforeEach(() => {
  vi.mocked(createLiveRenderer).mockReturnValue(null);
  fakeCalibrator().listTemplates.mockResolvedValue(TEMPLATES);
  serveSettings();
});

describe("the Edit pills", () => {
  it("open the Design editor and the Mockup dialogs, which Done closes", async () => {
    renderOrderPage();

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
    renderOrderPage();

    await userEvent.click(await screen.findByRole("button", { name: "Edit design" }));

    const editor = screen.getByRole("dialog", { name: "Design editor" });
    expect(within(editor).getByRole("button", { name: "Close" })).toHaveFocus();
  });

  it("are hidden once the server says the design is settled", async () => {
    renderOrderPage(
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
    renderOrderPage();

    const card = await screen.findByRole("region", { name: "Next step" });
    await userEvent.click(within(card).getByRole("button", { name: tool }));

    expect(screen.getByRole("dialog", { name: dialog })).toBeInTheDocument();
  });

  it("Generate anyway opens the Design editor on Generate new", async () => {
    const page = orderPage(
      { status: "needs_photo", versions: [], current_version: null },
      {
        presentation: presentation({
          tools: { can_edit: false },
          next: nextCard({ secondary: [{ label: "Generate anyway", tool: "design" }] }),
        }),
      },
    );
    renderOrderPage(page);

    await userEvent.click(await screen.findByRole("button", { name: "Generate anyway" }));

    const editor = screen.getByRole("dialog", { name: "Design editor" });
    expect(within(editor).getByRole("radio", { name: "Generate new" })).toBeChecked();
    expect(within(editor).getByRole("radio", { name: /^Edit/ })).toBeDisabled();
  });
});

describe("the Design editor", () => {
  it("picks the version it refines", async () => {
    const server = renderOrderPage(choosingPage()).on(
      "POST",
      "/api/orders/{receipt}/current-version",
      () => choosingPage("v2"),
    );
    await userEvent.click(await screen.findByRole("button", { name: "Refine Candidate A" }));
    const editor = within(screen.getByRole("dialog", { name: "Design editor" }));
    expect(editor.getByRole("img", { name: "Candidate A" })).toBeInTheDocument();

    const strip = within(editor.getByRole("radiogroup", { name: "Versions" }));
    await userEvent.click(strip.getByRole("radio", { name: /Candidate B/ }));

    expect(editor.getByRole("img", { name: "Candidate B" })).toBeInTheDocument();
    expect(strip.getByRole("radio", { name: /Candidate B/ })).toBeChecked();
    expect(server.sent("POST", `/api/orders/${RECEIPT}/current-version`)[0]?.body).toEqual({
      version: "v2",
    });
  });

  it("shows the buyer's photo, the listing's style reference and what the buyer said", async () => {
    const page = revision();
    page.custom.editor.style_reference = true;
    const { editor } = await openDesignEditor(page);

    expect(within(editor).getByRole("img", { name: "The buyer's photo" })).toHaveAttribute(
      "src",
      `/api/files/orders/${RECEIPT}/photo%2F1.jpg?editor=1`,
    );
    expect(
      within(editor).getByRole("img", { name: "The listing's style reference" }),
    ).toHaveAttribute(
      "src",
      "/api/files/style-references/Western%20Pet%20Portrait%20Tee/?editor=1",
    );
    expect(within(editor).getByRole("link", { name: "set on the listing" })).toHaveAttribute(
      "href",
      "/listings/Western%20Pet%20Portrait%20Tee",
    );
    expect(within(editor).getByText("What Marco said")).toBeInTheDocument();
    expect(within(editor).getByText("Just ordered! That's Pepper.")).toBeInTheDocument();
    expect(within(editor).getByText("Name on shirt: Biscuit")).toBeInTheDocument();
  });

  it("says when the listing has no style reference", async () => {
    const { editor } = await openDesignEditor();

    expect(within(editor).queryByRole("img", { name: "The listing's style reference" })).toBeNull();
    expect(within(editor).getByText("No style reference yet")).toBeInTheDocument();
  });

  it("starts on an edit of the current version with the buyer's change request as notes", async () => {
    const { editor } = await openDesignEditor();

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
    const { editor } = await openDesignEditor();

    await userEvent.click(within(editor).getByRole("radio", { name: "Generate new" }));

    expect(within(editor).getByRole("checkbox", { name: /GPT Image 2/ })).toBeChecked();
    expect(within(editor).getByLabelText("Generations")).toHaveValue(4);
    expect(within(editor).getByText(/^At most \$0\.20\./)).toBeInTheDocument();
  });

  it("runs the design agent with the job, notes, models and budget, then shows it working", async () => {
    const queued = revision({ status: "generating" }, { can_edit: false, can_generate: false });
    queued.custom.runs = [run({ state: "queued", started_at: null })];
    const { editor, server } = await openDesignEditor();
    server.on("POST", "/api/orders/{receipt}/runs", () => queued);

    await userEvent.click(within(editor).getByRole("button", { name: "Run design agent" }));

    expect(server.sent("POST", `/api/orders/${RECEIPT}/runs`)[0]?.body).toEqual({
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
    working.custom.runs = [run()];
    const { editor, server } = await openDesignEditor(working);
    expect(
      await within(editor).findByRole("status", { name: "Design agent working" }),
    ).toHaveTextContent("Starting");

    const stepped = revision({ status: "generating" });
    stepped.custom.runs = [
      run({ log: [{ at: "2026-12-02T14:31:00Z", text: "Editing with Nano Banana 2.1" }] }),
    ];
    answerOrder(server, stepped);
    act(() => stream.send({ ...orderEvent("app", { run: `${RECEIPT}-3`, step: "x" }), seq: 3 }));
    expect(await within(editor).findByText("Editing with Nano Banana 2.1")).toBeInTheDocument();

    const done = revision({
      versions: [
        ...revision().custom.order.versions,
        { id: "v3", model: "nano-banana-2.1", made_at: "2026-12-02T14:35:00Z", role: "candidate" },
      ],
      current_version: "v3",
    });
    done.custom.runs = [run({ state: "finished", versions: ["v3"] })];
    answerOrder(server, done);
    act(() => stream.send({ ...orderEvent("status", {}), seq: 4 }));

    await waitFor(() =>
      expect(within(editor).queryByRole("status", { name: "Design agent working" })).toBeNull(),
    );
    expect(within(editor).getByRole("img", { name: "Revision 2" })).toBeInTheDocument();
    expect(within(editor).getByRole("button", { name: "Run design agent" })).toBeEnabled();
  });

  it("says why the order refused the run", async () => {
    const { editor, server } = await openDesignEditor();
    server.on("POST", "/api/orders/{receipt}/runs", () =>
      refusal(422, "the listing doesn't allow gpt-image-2"),
    );

    await userEvent.click(within(editor).getByRole("button", { name: "Run design agent" }));

    expect(await within(editor).findByRole("alert")).toHaveTextContent(
      "the listing doesn't allow gpt-image-2",
    );
  });

  it("links the order's T3 thread once it has one, and starts nothing itself", async () => {
    const linked = revision();
    linked.custom.thread = { thread_id: "mcp:7a1c", link: LINK, started_at: null };
    const { editor } = await openDesignEditor(linked);

    expect(within(editor).getByRole("link", { name: "Open agent session" })).toHaveAttribute(
      "href",
      LINK,
    );
    expect(
      within(editor).queryByRole("button", { name: "Work on this with an agent" }),
    ).not.toBeInTheDocument();
  });

  it("offers no agent session before the order has a thread", async () => {
    const { editor } = await openDesignEditor();

    expect(within(editor).queryByRole("link", { name: "Open agent session" })).toBeNull();
  });

  it("counts revisions in its footer as the server words it", async () => {
    const line = "Sending the result uses revision 3, the first past the 2 free, at no extra cost.";
    const { editor } = await openDesignEditor(
      revision({ revisions_used: 2 }, { revision_line: line }),
    );

    expect(within(editor).getByText(line)).toBeInTheDocument();
  });

  it("is locked with the reason the server gives", async () => {
    const reason =
      "T3 Code isn't running, so the design agent can't start. Start T3 Code, then retry the order.";
    const locked = { design_lock: reason, can_edit: false, can_generate: false };
    const { editor } = await openDesignEditor(
      revision({ status: "blocked", blocked_reason: T3_DOWN }, locked),
    );

    expect(within(editor).getByText(reason)).toBeInTheDocument();
    expect(within(editor).getByRole("button", { name: "Run design agent" })).toBeDisabled();
  });

  it("locks when the buyer approves while it is open", async () => {
    const { editor, server } = await openDesignEditor();

    const approved = revision(
      { status: "approved" },
      {
        design_lock:
          "Locked: the buyer approved this design. A new design would need a new approval.",
        can_edit: false,
        can_generate: false,
      },
    );
    answerOrder(server, approved);
    act(() => stream.send({ ...orderEvent("status", {}), seq: 3 }));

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
    const server = renderOrderPage(page);
    await userEvent.click(await screen.findByRole("button", { name: "Edit mockup" }));
    const dialog = screen.getByRole("dialog", { name: "Mockup" });
    await within(dialog).findByText("porch", { selector: ".loc-tmpl__name" });
    return { dialog, server };
  }

  /** What each mockup save sent: the template and position, or `null` for a reset. */
  const mockupSaves = (server: ReturnType<typeof renderOrderPage>) =>
    server.taken
      .filter((t) => t.path === `/api/orders/${RECEIPT}/mockup`)
      .map((t) => (t.method === "DELETE" ? null : t.body));

  it("previews the current design on the listing's mockup in the ordered colour", async () => {
    const { dialog } = await openMockup();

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
    const { dialog, server } = await openMockup();
    server
      .on("PUT", "/api/orders/{receipt}/mockup", () => own)
      .on("DELETE", "/api/orders/{receipt}/mockup", () => orderPage());

    const porch = within(dialog).getByText("porch", { selector: ".loc-tmpl__name" });
    fireEvent.click(porch.closest(".loc-tmpl")?.querySelector(".loc-tmpl__head") as Element);
    const row = within(porch.closest(".loc-tmpl") as HTMLElement);
    await userEvent.click(row.getByRole("button", { name: "Use for this order" }));
    expect(mockupSaves(server)).toEqual([{ template: "porch", position: null }]);
    expect(await within(dialog).findByText("This order")).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("button", { name: "Reset to listing" }));
    await waitFor(() => expect(mockupSaves(server)).toEqual([expect.anything(), null]));
  });

  it("keeps the seller's choice while it saves, and sends a second change after the first", async () => {
    let land: (page: Page) => void = () => {};
    const { dialog, server } = await openMockup();
    server
      .on("PUT", "/api/orders/{receipt}/mockup", () => new Promise((resolve) => (land = resolve)))
      .on("DELETE", "/api/orders/{receipt}/mockup", () => orderPage());

    const porch = within(dialog).getByText("porch", { selector: ".loc-tmpl__name" });
    fireEvent.click(porch.closest(".loc-tmpl")?.querySelector(".loc-tmpl__head") as Element);
    const row = within(porch.closest(".loc-tmpl") as HTMLElement);
    await userEvent.click(row.getByRole("button", { name: "Use for this order" }));
    expect(await within(dialog).findByText("This order")).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("button", { name: "Reset to listing" }));
    expect(mockupSaves(server)).toHaveLength(1);
    expect(within(dialog).getByText("Listing default")).toBeInTheDocument();

    land(orderPage({ mockup: { template: "porch", position: null } }));
    await waitFor(() => expect(mockupSaves(server)).toEqual([expect.anything(), null]));
    expect(within(dialog).getByText("Listing default")).toBeInTheDocument();
  });

  it("is locked with the reason the server gives", async () => {
    const reason = "Locked while the order is blocked: start T3 Code, then retry the order.";
    const page = orderPage(
      { status: "blocked", blocked_reason: T3_DOWN },
      { presentation: presentation({ tools: { mockup_lock: reason } }) },
    );
    renderOrderPage(page);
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
    const server = renderOrderPage(page).on(
      "POST",
      "/api/orders/{receipt}/messages/{message}/classification",
      () => rerun,
    );
    const reclassify = () =>
      server.sent("POST", `/api/orders/${RECEIPT}/messages/ask/classification`);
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
    expect(reclassify()).toHaveLength(0);
    await userEvent.click(item.getByRole("button", { name: "Confirm" }));

    expect(reclassify()[0]?.body).toEqual({ classification: "question" });
    await waitFor(() => expect(item.getByText("Question")).toBeInTheDocument());
    expect(screen.getByText("Re-run as Question.")).toBeInTheDocument();
  });

  it("can be cancelled before it changes anything", async () => {
    const server = renderOrderPage(revision());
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

    expect(server.taken.filter((t) => t.method === "POST")).toHaveLength(0);
    expect(item.getByText("Changes requested")).toBeInTheDocument();
  });

  it("is only on a classified buyer message", async () => {
    renderOrderPage(revision());

    await screen.findByText("Just ordered! That's Pepper.");
    expect(screen.getAllByRole("button", { name: "Not right?" })).toHaveLength(1);
  });
});
