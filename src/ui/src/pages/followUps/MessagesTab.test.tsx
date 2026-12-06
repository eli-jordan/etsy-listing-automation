import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import * as followUpsApi from "../../api/followUps";
import type { FollowUpMessages, FollowUpPreview } from "../../api/followUps";
import * as api from "../../api/workspaceSettings";
import type { WorkspaceSettings } from "../../api/workspaceSettings";
import { CUSTOM_DESIGNS_FIELDS, FOLLOW_UPS } from "../../test/customDesigns";
import { MessagesTab } from "./MessagesTab";

// The Orders page's Follow-up messages tab, laid out as a custom listing's Buyer messages tab:
// the three messages in order on the left, the one picked on the right in Preview or Edit.

const WEIGHTS = {
  reviews: 30,
  favourites_per_day: 30,
  search_rank: 20,
  views_per_day: 10,
  shop_sales: 5,
  shop_rating: 5,
};

function settings(followUps: Partial<WorkspaceSettings["follow_ups"]> = {}): WorkspaceSettings {
  return {
    revision: "s1",
    template_positions: { scale: { min: 0.8, max: 1.1 }, offset: 0.1, rotation: 15 },
    concurrency: 1,
    providers: [{ name: "codex", enabled: true }],
    weights: WEIGHTS,
    default_weights: WEIGHTS,
    step_limit_minutes: 5,
    run_limit_minutes: 20,
    ...CUSTOM_DESIGNS_FIELDS,
    follow_ups: { ...FOLLOW_UPS, signature: "Eli", ...followUps },
  };
}

const SHIPPED = "Hi {buyer_first_name},\nTrack it here: {tracking_url}\n{signature}";

type Kind = FollowUpMessages["templates"][number]["kind"];

function template(kind: Kind, title: string, text: string): FollowUpMessages["templates"][number] {
  return {
    kind,
    title,
    default_ref: `common-copy/follow_up_messages/${kind}.md`,
    default_text: text,
  };
}

function file(
  kind: Kind,
  title: string,
  text: string,
  ref = `common-copy/follow_up_messages/${kind}.md`,
): FollowUpMessages["files"][number] {
  return { ref, title, summary: null, kinds: [kind], text, revision: "absent" };
}

const HOLIDAY = file(
  "shipped",
  "Shipped, holidays",
  "Your gift is on its way, {buyer_first_name}!",
  "common-copy/follow_up_messages/shipped-2.md",
);

const CATALOG: FollowUpMessages = {
  templates: [
    template("shipped", "Shipped", SHIPPED),
    template("delivered", "Delivered check-in", "Hi {buyer_first_name}, like it?"),
    template("review-request", "Review request", "A review? {review_url}"),
  ],
  files: [
    file("shipped", "Shipped", SHIPPED),
    { ...HOLIDAY, revision: "h1" },
    file("delivered", "Delivered check-in", "Hi {buyer_first_name}, like it?"),
    file("review-request", "Review request", "A review? {review_url}"),
  ],
  placeholders: [
    { name: "buyer_first_name", label: "Buyer's first name" },
    { name: "tracking_url", label: "Tracking link" },
    { name: "review_url", label: "Review link" },
    { name: "signature", label: "Your name" },
  ],
};

/** The server's fill, standing in for every placeholder with nothing. */
function echo(text: string): FollowUpPreview {
  return { lines: text.split("\n").map((line) => [{ text: line, placeholder: null }]), dropped: 0 };
}

let save: MockInstance<typeof api.saveSettings>;
let preview: MockInstance<typeof followUpsApi.previewFollowUpMessage>;
beforeEach(() => {
  vi.spyOn(api, "getModelCatalogs").mockResolvedValue({ cache_seconds: 1800, providers: {} });
  vi.spyOn(followUpsApi, "getFollowUpMessages").mockResolvedValue(CATALOG);
  preview = vi
    .spyOn(followUpsApi, "previewFollowUpMessage")
    .mockImplementation((text) => Promise.resolve(echo(text)));
  save = vi.spyOn(api, "saveSettings").mockResolvedValue({ kind: "saved", settings: settings() });
});
afterEach(() => vi.restoreAllMocks());

async function open(loaded = settings()) {
  vi.spyOn(api, "getSettings").mockResolvedValue(loaded);
  render(<MessagesTab />);
  return screen.findByRole("list", { name: "Follow-up messages" });
}

function lastFollowUps() {
  return save.mock.calls.at(-1)?.[1].follow_ups;
}

describe("MessagesTab", () => {
  it("lists the three messages in order, each on or off", async () => {
    const list = await open(settings({ delivered: { send: false, after_days: 1 } }));

    const items = within(list).getAllByRole("button");
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringContaining("Shipped"),
      expect.stringContaining("Delivered check-in"),
      expect.stringContaining("Review request"),
    ]);
    expect(within(items[0] as HTMLElement).getByText("On")).toBeInTheDocument();
    expect(within(items[1] as HTMLElement).getByText("Off")).toBeInTheDocument();
  });

  it("previews the message as the server fills it for a sample order", async () => {
    preview.mockResolvedValue({
      lines: [
        [
          { text: "Hi ", placeholder: null },
          { text: "Sam", placeholder: "buyer_first_name" },
          { text: ",", placeholder: null },
        ],
        [{ text: "Eli", placeholder: "signature" }],
      ],
      dropped: 1,
    });
    await open();

    expect(screen.getByRole("heading", { name: /Shipped/ })).toBeInTheDocument();
    expect(await screen.findByText("Sam")).toHaveClass("bm-fill");
    expect(screen.getByText("Eli")).toHaveClass("bm-fill");
    expect(screen.getByText(/1 line left out/)).toBeInTheDocument();
    expect(preview).toHaveBeenCalledWith(SHIPPED);
  });

  it("edits the text with placeholder chips and saves it to its common-copy file", async () => {
    const saved = vi.spyOn(followUpsApi, "saveFollowUpFile").mockResolvedValue({
      ...file("shipped", "Shipped", "Hello {buyer_first_name}"),
      revision: "r2",
    });
    await open();
    await userEvent.click(screen.getByRole("radio", { name: "Edit" }));
    const text = screen.getByRole("textbox", { name: "Shipped text" });

    fireEvent.change(text, { target: { value: "Hello " } });
    await userEvent.click(screen.getByRole("button", { name: "Buyer's first name" }));

    await waitFor(() =>
      expect(saved).toHaveBeenCalledWith(
        "common-copy/follow_up_messages/shipped.md",
        "Hello {buyer_first_name}",
        "absent",
      ),
    );
    expect(save).not.toHaveBeenCalled();
    expect(
      screen.getByText("Saved in common-copy/follow_up_messages/shipped.md"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reset to the default" })).toBeInTheDocument();
  });

  it("says why a save to the file was refused", async () => {
    vi.spyOn(followUpsApi, "saveFollowUpFile").mockRejectedValue(
      new Error("common-copy/follow_up_messages/shipped.md changed on disk"),
    );
    await open();
    await userEvent.click(screen.getByRole("radio", { name: "Edit" }));
    const text = screen.getByRole("textbox", { name: "Shipped text" });

    fireEvent.change(text, { target: { value: "Hello" } });
    fireEvent.blur(text);

    expect(await screen.findByRole("alert")).toHaveTextContent("changed on disk");
  });

  it("takes each message's text from the common-copy file picked for it", async () => {
    await open(settings({ shipped: { send: true, ref: HOLIDAY.ref } }));

    expect(
      await screen.findByText("Your gift is on its way,", { exact: false }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Shipped, holidays/ }));
    const options = screen.getByRole("listbox", { name: "Message text sources" });
    expect(
      within(options)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual([expect.stringContaining("Shipped"), expect.stringContaining("Shipped, holidays")]);
    const [shopDefault] = within(options).getAllByRole("option");
    expect(shopDefault).toHaveTextContent("Shop default");
    await userEvent.click(shopDefault as HTMLElement);

    await waitFor(() => expect(lastFollowUps()).toEqual({ shipped: { ref: null } }));
  });

  it("makes a new common-copy file from the text and picks it", async () => {
    const made = vi
      .spyOn(followUpsApi, "createFollowUpFile")
      .mockResolvedValue(
        file("shipped", "Shipped 3", SHIPPED, "common-copy/follow_up_messages/shipped-3.md"),
      );
    await open();

    await userEvent.click(
      screen.getByRole("button", { name: /common-copy\/follow_up_messages\/shipped.md/ }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "New common-copy file from this text" }),
    );

    expect(made).toHaveBeenCalledWith("shipped", SHIPPED);
    await waitFor(() =>
      expect(lastFollowUps()).toEqual({
        shipped: { ref: "common-copy/follow_up_messages/shipped-3.md" },
      }),
    );
  });

  it("says why the server refuses a placeholder no follow-up fills", async () => {
    preview.mockImplementation((text) =>
      text.includes("{oops}")
        ? Promise.reject(new Error("unknown placeholder {oops}; use one of {buyer_first_name}"))
        : Promise.resolve(echo(text)),
    );
    vi.spyOn(followUpsApi, "saveFollowUpFile").mockRejectedValue(
      new Error("no follow-up fills {oops}"),
    );
    await open();
    await userEvent.click(screen.getByRole("radio", { name: "Edit" }));
    const text = screen.getByRole("textbox", { name: "Shipped text" });

    fireEvent.change(text, { target: { value: "Hi {oops}" } });
    fireEvent.blur(text);

    await waitFor(() =>
      expect(screen.getAllByRole("alert").map((alert) => alert.textContent)).toEqual([
        "no follow-up fills {oops}",
        "unknown placeholder {oops}; use one of {buyer_first_name}",
      ]),
    );
    expect(save).not.toHaveBeenCalled();
  });

  it("turns a message off, and sets the check-in's delay", async () => {
    const list = await open();
    await userEvent.click(within(list).getByRole("button", { name: /Delivered check-in/ }));

    await userEvent.click(screen.getByRole("checkbox"));
    await waitFor(() => expect(lastFollowUps()).toEqual({ delivered: { send: false } }));

    const days = screen.getByRole("textbox", { name: "Days after delivery" });
    fireEvent.change(days, { target: { value: "3" } });
    fireEvent.blur(days);
    await waitFor(() =>
      expect(lastFollowUps()).toEqual({ delivered: { send: false, after_days: 3 } }),
    );
  });

  it("saves the name the messages are signed with", async () => {
    await open();
    const name = screen.getByRole("textbox", { name: "Sign messages as" });

    fireEvent.change(name, { target: { value: "Eli J" } });
    fireEvent.blur(name);

    await waitFor(() => expect(lastFollowUps()).toEqual({ signature: "Eli J" }));
  });
});
