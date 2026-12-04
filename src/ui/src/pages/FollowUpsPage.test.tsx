import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as followUpsApi from "../api/followUps";
import type { FollowUpList, FollowUpRow, FollowUpStep } from "../api/followUps";
import { FollowUpsPage } from "./FollowUpsPage";

const NOW = "2026-12-04T12:00:00Z";

function steps(
  states: [FollowUpStep["state"], FollowUpStep["state"], FollowUpStep["state"]],
): FollowUpStep[] {
  return [
    { kind: "shipped", title: "Shipped", state: states[0], note: "Shipped", at: NOW },
    {
      kind: "delivered",
      title: "Delivered check-in",
      state: states[1],
      note: "After delivery",
      at: null,
    },
    {
      kind: "review-request",
      title: "Review request",
      state: states[2],
      note: "If they're happy",
      at: null,
    },
  ];
}

function row(overrides: Partial<FollowUpRow> = {}): FollowUpRow {
  return {
    receipt: 4270000001,
    buyer_first_name: "Sam",
    product: "Duck Debugging Tee",
    ordered_at: "2026-12-01T09:00:00Z",
    shipped_at: "2026-12-04T10:00:00Z",
    delivered_at: null,
    parcels: [{ number: "1Z999", carrier: "UPS", url: "https://www.ups.com/track?tracknum=1Z999" }],
    custom: false,
    group: "to_send",
    label: "Send shipped",
    due: "shipped",
    due_since: "2026-12-04T10:00:00Z",
    message: "Hi Sam,\n\nThanks for your order! It's on its way to you.",
    reply: null,
    reply_action: null,
    review: null,
    steps: steps(["now", "todo", "todo"]),
    ...overrides,
  };
}

const UNHAPPY_REPLY: NonNullable<FollowUpRow["reply"]> = {
  text: "The sleeves are too short",
  at: NOW,
  reading: "unhappy",
  read_by: "ai",
  note: "says the fit is wrong",
  read_error: null,
};

const UNHAPPY = row({
  receipt: 4270000002,
  buyer_first_name: "Ana",
  group: "needs_you",
  label: "Ana isn't happy",
  due: null,
  due_since: null,
  message: null,
  reply: UNHAPPY_REPLY,
  reply_action: "reply",
  steps: steps(["done", "done", "skipped"]),
});

const WAITING = row({
  receipt: 4270000003,
  buyer_first_name: "Lee",
  group: "waiting",
  label: "On the way",
  due: null,
  message: null,
  steps: steps(["done", "todo", "todo"]),
});

const DONE = row({
  receipt: 4270000004,
  buyer_first_name: "Kim",
  group: "done",
  label: "Reviewed",
  due: null,
  message: null,
  review: { rating: 5, text: "Love it", at: NOW },
  steps: steps(["done", "done", "done"]),
});

function list(follow_ups: FollowUpRow[]): FollowUpList {
  return {
    follow_ups,
    to_send: follow_ups.filter((r) => r.group === "to_send").length,
    needs_you: follow_ups.filter((r) => r.group === "needs_you").length,
    synced_at: NOW,
    sync_error: null,
    extension_alert: null,
  };
}

function renderPage(path = "/follow-ups") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/follow-ups" element={<FollowUpsPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.spyOn(followUpsApi, "listFollowUps").mockResolvedValue(list([row(), UNHAPPY, WAITING, DONE]));
});

afterEach(() => vi.restoreAllMocks());

describe("FollowUpsPage", () => {
  it("groups the orders: to send, needs you, waiting, and done folded away", async () => {
    renderPage();

    const toSend = await screen.findByRole("region", { name: "To send" });
    expect(within(toSend).getByText("Hi Sam,", { exact: false })).toBeInTheDocument();
    expect(within(toSend).getByText("Shipped", { selector: ".tag" })).toBeInTheDocument();
    const needs = screen.getByRole("region", { name: "Needs you" });
    expect(within(needs).getByText("“The sleeves are too short”")).toBeInTheDocument();
    expect(within(needs).getByText("Not happy")).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "Waiting" })).getByText("On the way"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Kim")).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Orders/ })).toHaveTextContent("Orders2");
  });

  it("opens the order on Etsy with the message handed to the extension", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "Send on Etsy" }));

    expect(open).toHaveBeenCalledWith(
      expect.stringMatching(/\/your\/orders\/sold\?order_id=4270000001#studio-assist=shipped$/),
      "_blank",
      "noopener",
    );
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent(
      "Studio assist fills in the message",
    );
  });

  it("marks a message sent by hand and shows the list the server answers", async () => {
    const sent = vi.spyOn(followUpsApi, "markSent").mockResolvedValue(list([WAITING]));
    renderPage();
    const button = await screen.findByRole("button", { name: "Mark as sent" });
    vi.mocked(followUpsApi.listFollowUps).mockResolvedValue(list([WAITING]));

    await userEvent.click(button);

    expect(sent).toHaveBeenCalledWith(4270000001, "shipped");
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "To send" })).not.toBeInTheDocument(),
    );
    expect(screen.getByText("You're all caught up", { exact: false })).toBeInTheDocument();
  });

  it("skips a message", async () => {
    const skip = vi.spyOn(followUpsApi, "skipMessage").mockResolvedValue(list([WAITING]));
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "Skip" }));

    expect(skip).toHaveBeenCalledWith(4270000001, "shipped");
  });

  it("lets the seller say an unhappy reply was handled, or that they're happy after all", async () => {
    const handled = vi.spyOn(followUpsApi, "markHandled").mockResolvedValue(list([]));
    const read = vi.spyOn(followUpsApi, "readAs").mockResolvedValue(list([]));
    renderPage();
    const needs = await screen.findByRole("region", { name: "Needs you" });

    await userEvent.click(within(needs).getByRole("button", { name: "Handled" }));
    expect(handled).toHaveBeenCalledWith(4270000002);

    await userEvent.click(within(needs).getByRole("button", { name: "They're happy after all" }));
    expect(read).toHaveBeenCalledWith(4270000002, "happy");
  });

  it("asks whether an unclear reply is happy", async () => {
    const unclear = row({
      ...UNHAPPY,
      label: "Is Ana happy?",
      reply_action: "confirm",
      reply: { ...UNHAPPY_REPLY, reading: "unclear" },
    });
    vi.mocked(followUpsApi.listFollowUps).mockResolvedValue(list([unclear]));
    const read = vi.spyOn(followUpsApi, "readAs").mockResolvedValue(list([]));
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "They're happy" }));

    expect(read).toHaveBeenCalledWith(4270000002, "happy");
  });

  it("shows the finished orders on asking", async () => {
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: /Show the 1 finished/ }));

    expect(screen.getByText("Kim")).toBeInTheDocument();
    expect(screen.getByLabelText("5 stars")).toBeInTheDocument();
  });

  it("checks Etsy now", async () => {
    const check = vi.spyOn(followUpsApi, "checkFollowUps").mockResolvedValue(list([]));
    renderPage();
    await screen.findByRole("region", { name: "To send" });
    vi.mocked(followUpsApi.listFollowUps).mockResolvedValue(list([]));

    await userEvent.click(screen.getByRole("button", { name: "Check now" }));

    expect(check).toHaveBeenCalled();
    expect(await screen.findByText("No orders to follow up yet")).toBeInTheDocument();
  });

  it("says when the last check couldn't finish", async () => {
    vi.mocked(followUpsApi.listFollowUps).mockResolvedValue({
      ...list([row()]),
      sync_error: "Printify deliveries: down",
    });
    renderPage();

    expect(
      await screen.findByText(/couldn't finish everything: Printify deliveries: down/),
    ).toBeInTheDocument();
  });
});
