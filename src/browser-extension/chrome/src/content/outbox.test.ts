// The tab's side of an approved send: it runs its job once, however often Etsy rewrites the
// address while it sends, and carries the job on when Message buyer opens the conversation.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OutboxSend } from "../api";
import type { SendOutcome } from "../etsy/send";
import { runOutboxJob } from "./outbox";

const RECEIPT = 3881290457;
const sends = vi.hoisted(() => ({ sendInConversation: vi.fn(), sendShipBy: vi.fn(), startConversation: vi.fn() }));
const ask = vi.hoisted(() => vi.fn());
vi.mock("../etsy/send", () => sends);
vi.mock("../messages", () => ({ ask }));

const send: OutboxSend = {
  receipt: RECEIPT,
  kind: "shipped",
  text: "Hi Hannah, your shirt is on its way!",
  conversation_id: null,
  ship_by_to: null,
  attachments: [],
};
const SENT: SendOutcome = { ok: true, message: null, messages: [] };

let done: unknown[];

beforeEach(() => {
  done = [];
  ask.mockImplementation(async (request: { type: string }) => {
    if (request.type === "outboxJob") return { ok: true, job: { send, files: [] } };
    done.push(request);
    return { ok: true };
  });
});

afterEach(() => {
  vi.clearAllMocks();
  history.replaceState(null, "", "/");
});

describe("a tab's send", () => {
  it("runs once while Etsy rewrites the address mid-send", async () => {
    history.replaceState(null, "", "/messages/1489203317");
    let finish: (outcome: SendOutcome) => void = () => {};
    sends.sendInConversation.mockReturnValue(new Promise<SendOutcome>((resolve) => (finish = resolve)));

    const first = runOutboxJob();
    const second = runOutboxJob();
    await vi.waitFor(() => expect(sends.sendInConversation).toHaveBeenCalled());
    finish(SENT);
    await Promise.all([first, second]);

    expect(sends.sendInConversation).toHaveBeenCalledTimes(1);
    expect(done).toEqual([{ type: "outboxDone", outcome: SENT, conversation: "1489203317" }]);
  });

  it("carries on in the conversation Message buyer opens on the same page", async () => {
    history.replaceState(null, "", `/your/orders/sold/new?order_id=${RECEIPT}`);
    sends.startConversation.mockImplementation(() => {
      history.replaceState(null, "", "/messages/1489203317");
      return true;
    });
    sends.sendInConversation.mockResolvedValue(SENT);

    await runOutboxJob();

    expect(sends.sendInConversation).toHaveBeenCalledTimes(1);
    expect(done).toEqual([{ type: "outboxDone", outcome: SENT, conversation: "1489203317" }]);
  });
});
