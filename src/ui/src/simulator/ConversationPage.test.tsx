import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeApi } from "../test/api";
import * as api from "./api";

function found<T extends Element>(selector: string): T {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`nothing matches ${selector}`);
  return el;
}
import { ConversationPage } from "./ConversationPage";
import { InboxPage } from "./InboxPage";

const RECEIPT = 9000000001;
const AT = new Date().toISOString();

const conversation: api.Conversation = {
  receipt: RECEIPT,
  buyer: "Maya R.",
  place: "Leeds, United Kingdom",
  unread: false,
  checkout_note: "A birthday present!",
  created_at: AT,
  order: { status: "proof_sent", reminder: AT, print_anyway: AT },
  messages: [
    {
      id: "1",
      sender: "buyer",
      text: "This is Biscuit",
      at: AT,
      files: [{ name: "00001.jpg", url: "/simulator/uploads/00001.jpg" }],
    },
    { id: "2", sender: "seller", text: "Here is your proof", at: AT, files: [] },
  ],
};

const summary: api.Summary = {
  receipt: RECEIPT,
  buyer: "Maya R.",
  place: "Leeds, United Kingdom",
  unread: true,
  last_message: "This is Biscuit",
  last_sender: "buyer",
  last_at: AT,
  order: { status: "proof_sent", reminder: null, print_anyway: null },
  phase: "custom",
  follow_up: null,
};

const overview: api.Overview = {
  workspace: "C:/sim",
  copied_from: "C:/live",
  copied_at: AT,
  conversations: [summary],
};

/** `POST /api/simulator/conversations/mark`. */
const markConversations = vi.fn<(receipts: number[], unread: boolean) => void>();
/** `POST /api/simulator/conversations/{receipt}/skip-deadline`. */
const skipDeadline = vi.fn<(receipt: number) => unknown>();

beforeEach(() => {
  markConversations.mockReset();
  skipDeadline.mockReset();
  fakeApi()
    .on("GET", "/api/simulator/conversations/{receipt}", () => conversation)
    .on("POST", "/api/simulator/conversations/mark", ({ body }) => {
      const { receipts, unread } = body as { receipts: number[]; unread: boolean };
      markConversations(receipts, unread);
      return {};
    })
    .on("POST", "/api/simulator/conversations/{receipt}/skip-deadline", ({ params }) =>
      skipDeadline(Number(params.receipt)),
    );
  sessionStorage.clear();
});
afterEach(() => vi.restoreAllMocks());

async function opened() {
  const say = vi.fn();
  render(
    <ConversationPage
      receipt={RECEIPT}
      overview={overview}
      refresh={() => Promise.resolve()}
      say={say}
    />,
  );
  await screen.findByText("This is Biscuit");
  await screen.findByRole("button", { name: "Buyer · Maya R." });
  return say;
}

describe("the conversation, in the markup the extension reads", () => {
  it("shows Etsy's thread, order link and reply box", async () => {
    await opened();

    const list = found(".scrolling-message-list");
    expect(list.querySelector("#emoji-reaction-bubble-1")).not.toBeNull();
    expect(list.querySelector("img.convo-user-avatar-large")).not.toBeNull();
    expect(list.querySelector("img[data-studio-assist-attachment]")?.getAttribute("src")).toBe(
      "/simulator/uploads/00001.jpg",
    );
    const labels = [...list.querySelectorAll(".screen-reader-only")].map((l) => l.textContent);
    expect(labels).toEqual(["Date:", "Message:", "Message:"]);
    expect(document.querySelector(".buyer-info a")?.textContent).toMatch(/#9000000001$/);
    expect(document.querySelector('textarea[placeholder="Type your reply"]')).not.toBeNull();
    expect(document.querySelector('input[type="file"][accept*="image"]')).not.toBeNull();
    expect(screen.getByRole("button", { name: "Create custom order" })).toBeInTheDocument();
    await waitFor(() => expect(markConversations).toHaveBeenCalledWith([RECEIPT], false));
  });

  it("attaches a file through the hidden input as a chip Etsy names Remove <file>, and sends both", async () => {
    const send = vi
      .spyOn(api, "sendMessage")
      .mockResolvedValue({ id: "3", sender: "seller", text: "Your proof", at: AT, files: [] });
    await opened();
    const input = found<HTMLInputElement>('input[type="file"][accept*="image"]');
    const file = new File(["png"], "proof-9000000001.png", { type: "image/png" });

    fireEvent.change(input, { target: { files: [file] } });
    fireEvent.change(screen.getByPlaceholderText("Type your reply"), {
      target: { value: "Your proof" },
    });
    expect(screen.getByRole("button", { name: "Remove proof-9000000001.png" })).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Send" })));

    expect(send).toHaveBeenCalledWith(RECEIPT, "seller", "Your proof", [file]);
  });

  it("keeps Etsy's reply box in the page while the buyer writes, and its file input apart", async () => {
    await opened();
    fireEvent.click(screen.getByRole("button", { name: "Buyer · Maya R." }));

    expect(document.querySelector(".compose")?.hasAttribute("hidden")).toBe(true);
    expect(document.querySelectorAll('input[type="file"][accept*="image"]')).toHaveLength(1);
    expect(screen.getByPlaceholderText("Write as Maya R.…")).toBeInTheDocument();
    expect(sessionStorage.getItem("simulator-sending-as")).toBe("buyer");
  });

  it("skips to the next deadline and says which one ran", async () => {
    skipDeadline.mockReturnValue({ deadline: "reminder", ran: true });
    const say = await opened();

    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Skip to next deadline" })),
    );

    await waitFor(() =>
      expect(say).toHaveBeenCalledWith({ text: "Skipped to the reminder; the deadlines job ran." }),
    );
  });
});

describe("the inbox", () => {
  it("lists each buyer as Etsy's card, and marks the ticked ones unread", async () => {
    render(<InboxPage overview={overview} refresh={() => Promise.resolve()} say={vi.fn()} />);

    const row = found('a.convo-card-link[href="/messages/9000000001"]');
    expect(row.querySelector(".screen-reader-only")?.textContent).toBe("unread message");
    fireEvent.click(screen.getByRole("checkbox", { name: "Select conversation" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Mark Unread" })));

    await waitFor(() => expect(markConversations).toHaveBeenCalledWith([RECEIPT], true));
  });

  it("labels an order by its follow-ups once they own it, and by its status before", () => {
    const shipped = {
      ...summary,
      order: { status: "shipped", reminder: null, print_anyway: null },
      phase: "follow_ups" as const,
      follow_up: "Send shipped note",
    };
    const conversations = [
      { ...summary, follow_up: "Waiting to ship" },
      { ...shipped, receipt: 2 },
    ];
    render(
      <InboxPage
        overview={{ ...overview, conversations }}
        refresh={() => Promise.resolve()}
        say={vi.fn()}
      />,
    );

    expect(found('a[href="/messages/9000000001"] .sim-status').textContent).toBe("Proof sent");
    expect(found('a[href="/messages/2"] .sim-status').textContent).toBe("Send shipped note");
  });

  it("starts with a purchase when there are no buyers", () => {
    render(
      <InboxPage
        overview={{ ...overview, conversations: [] }}
        refresh={() => Promise.resolve()}
        say={vi.fn()}
      />,
    );
    expect(screen.getByText("No buyers yet")).toBeInTheDocument();
  });
});
