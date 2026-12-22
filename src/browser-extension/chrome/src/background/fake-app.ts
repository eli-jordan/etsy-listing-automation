// Fakes the background tests share.
import type { AppClient, CapturedMessage, OutboxSend } from "../api";

export const RECEIPT = 4271093384;
export const buyer = (id: string, text = "hi"): CapturedMessage => ({ id, sender: "buyer", text, at: null });
export const seller = (id: string, text = "ok"): CapturedMessage => ({ id, sender: "seller", text, at: null });

export const CLAIM = "claim-1";
export const approvedSend = (over: Partial<OutboxSend> = {}): OutboxSend => ({
  receipt: RECEIPT,
  kind: "shipped",
  text: "Hi Hannah, your shirt is on its way!",
  conversation_id: 1489203317,
  ship_by_to: null,
  attachments: [],
  since: 1798473600,
  ...over,
});

/** The app's extension endpoints, recording each call in order. */
export function fakeApp(overrides: Partial<AppClient> = {}) {
  const calls: [string, unknown][] = [];
  const app: AppClient = {
    version: async () => ({ version: "b2", simulator: false }),
    order: async () => {
      throw new Error("unused");
    },
    needsYou: async () => ({ orders: [] }),
    sendWatch: async () => ({ conversations: [], new_conversation: false, outbox: [] }),
    shipByNote: async (_receipt, to) => ({ to, note: null }),
    shipByMoved: async (_receipt, to) => ({ to }),
    messages: async (body) => {
      calls.push(["messages", body]);
      return {
        recorded: body.messages.map((m) => m.id),
        duplicates: [],
        classify_run: null,
        attachments: [],
      };
    },
    sent: async (body) => {
      calls.push(["sent", body]);
      return { status: "proof_sent", proof: 1, duplicate: false };
    },
    health: async (body) => {
      calls.push(["health", body]);
      return { report: body, version: "b1", at: "", alert: null };
    },
    image: async () => new Blob(),
    attachment: async (receipt, messageId, url) => {
      calls.push(["attachment", { receipt, messageId, url }]);
      return { status: "photo_check" };
    },
    outboxClaim: async (receipt) => {
      calls.push(["claim", receipt]);
      return { send: approvedSend({ receipt }), claim: CLAIM };
    },
    outboxSent: async (receipt, body) => void calls.push(["outboxSent", { receipt, ...body }]),
    outboxFailed: async (receipt, body) => void calls.push(["outboxFailed", { receipt, ...body }]),
    ...overrides,
  };
  return { app, calls };
}
