// The tab's side of an approved send: it runs its job once, however often Etsy rewrites the
// address while it sends, in the conversation or from the order's page.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OutboxSend } from "../api";
import type { SendOutcome } from "../etsy/send";
import { runOutboxJob } from "./outbox";

const RECEIPT = 3881290457;
const sends = vi.hoisted(() => ({
  failed: (error: string) => ({ ok: false, error, maybeSent: false }),
  sendInConversation: vi.fn(),
  sendShipBy: vi.fn(),
  sendFromOrder: vi.fn(),
}));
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
  since: 1798473600,
};
const UNTIL = 1798473780000;
const SENT: SendOutcome = { ok: true, message: null, messages: [] };

let done: unknown[];

beforeEach(() => {
  done = [];
  ask.mockImplementation(async (request: { type: string }) => {
    if (request.type === "outboxJob") return { ok: true, job: { send, files: [], until: UNTIL } };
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
    expect(sends.sendInConversation).toHaveBeenCalledWith(document, expect.objectContaining({ receipt: RECEIPT, since: new Date(1798473600 * 1000) }), { until: UNTIL });
    expect(done).toEqual([{ type: "outboxDone", outcome: SENT, conversation: "1489203317" }]);
  });

  it("sends a buyer's first message from the order's page", async () => {
    history.replaceState(null, "", `/your/orders/sold/new?order_id=${RECEIPT}`);
    sends.sendFromOrder.mockResolvedValue(SENT);

    await runOutboxJob();

    expect(sends.sendFromOrder).toHaveBeenCalledWith(document, { receipt: RECEIPT, text: send.text, files: [] }, { until: UNTIL });
    expect(done).toEqual([{ type: "outboxDone", outcome: SENT, conversation: null }]);
  });

  it("reports a job the app couldn't hand over as not sent, rather than leaving it to time out", async () => {
    ask.mockImplementation(async (request: { type: string }) => {
      if (request.type === "outboxJob") return { ok: false, error: "/api/mockup-preview: HTTP 500" };
      done.push(request);
      return { ok: true };
    });

    await runOutboxJob();

    expect(done).toEqual([
      { type: "outboxDone", outcome: { ok: false, error: "/api/mockup-preview: HTTP 500", maybeSent: false }, conversation: null },
    ]);
  });
});
