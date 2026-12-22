// The worker's side of an approved send (ADR-0079): claim, open the tab, hand the tab its job,
// report and close; and a tab that never reports given up at a later poll.
import { describe, expect, it } from "vitest";
import type { OutboxSend } from "../api";
import { RECEIPT, fakeApp, seller } from "./fake-app";
import { GAVE_UP, NEVER_LOADED, OUTBOX_TAB_MS, jobFor, outboxDone, outboxUrl, startOutbox, type OutboxDeps } from "./outbox";
import { memoryStore } from "./store";

const TEXT = "Hi Hannah, your shirt is on its way!";
const send = (over: Partial<OutboxSend> = {}): OutboxSend => ({
  receipt: RECEIPT,
  kind: "shipped",
  text: TEXT,
  conversation_id: 1489203317,
  ship_by_to: null,
  attachments: [],
  approved_at: 1798473600,
  ...over,
});

function setup(overrides: Parameters<typeof fakeApp>[0] = {}) {
  const { app, calls } = fakeApp(overrides);
  const opened: string[] = [];
  const closed: number[] = [];
  const captured: unknown[] = [];
  let clock = 1_000_000;
  const deps: OutboxDeps = {
    app,
    store: memoryStore(),
    now: () => clock,
    tabs: {
      open: async (url) => {
        opened.push(url);
        return 7;
      },
      close: async (tab) => void closed.push(tab),
    },
    capture: async (receipt, messages, conversation) => void captured.push({ receipt, messages, conversation }),
  };
  const later = (ms: number) => (clock += ms);
  return { deps, calls, opened, closed, captured, later };
}

describe("the outbox's address", () => {
  it("opens the conversation when the app knows it, else the order", () => {
    expect(outboxUrl(send())).toBe(`https://www.etsy.com/messages/1489203317#studio-assist-outbox=${RECEIPT}`);
    expect(outboxUrl(send({ conversation_id: null }))).toBe(
      `https://www.etsy.com/your/orders/sold?order_id=${RECEIPT}#studio-assist-outbox=${RECEIPT}`,
    );
    expect(outboxUrl(send({ kind: "ship-by-extended", ship_by_to: 1798498740 }))).toContain("/your/orders/sold?order_id=");
  });
});

describe("an approved send", () => {
  it("is claimed before its tab opens, and the tab alone gets the job", async () => {
    const { deps, calls, opened } = setup();

    expect(await startOutbox(deps, [send()])).toBe(RECEIPT);

    expect(calls).toEqual([["claim", RECEIPT]]);
    expect(opened).toHaveLength(1);
    expect(await jobFor(deps, 7)).toEqual(send());
    expect(await jobFor(deps, 8)).toBeNull();
    expect(await jobFor(deps, undefined)).toBeNull();
  });

  it("isn't sent when another Chrome claimed it first", async () => {
    const { deps, opened } = setup({
      outboxClaim: async () => {
        throw new Error("This order has no approved message waiting to send.");
      },
    });

    expect(await startOutbox(deps, [send()])).toBeNull();
    expect(opened).toEqual([]);
  });

  it("runs in a buyer simulator beside Etsy, each with its own tab", async () => {
    const etsy = setup();
    const simulator = setup();
    const sim = { ...simulator.deps, store: etsy.deps.store, etsyUrl: "http://localhost:8100" };
    await startOutbox(etsy.deps, [send()]);

    expect(await startOutbox(sim, [send({ receipt: 9000000001, conversation_id: null })])).toBe(9000000001);

    expect(simulator.opened).toEqual(["http://localhost:8100/your/orders/sold?order_id=9000000001#studio-assist-outbox=9000000001"]);
    expect((await jobFor(etsy.deps, 7))?.receipt).toBe(RECEIPT);
    expect((await jobFor(sim, 7))?.receipt).toBe(9000000001);
  });

  it("goes one at a time", async () => {
    const { deps, opened } = setup();
    await startOutbox(deps, [send()]);

    expect(await startOutbox(deps, [send({ receipt: 2 })])).toBeNull();
    expect(opened).toHaveLength(1);
  });

  it("reports what the tab read back, records the thread and closes the tab", async () => {
    const { deps, calls, closed, captured } = setup();
    await startOutbox(deps, [send()]);
    const message = { ...seller("seller-abc", TEXT), at: "2026-12-03T11:58:00.000Z" };

    await outboxDone(deps, 7, { ok: true, message, messages: [message] }, "1489203317");

    expect(calls.at(-1)).toEqual([
      "outboxSent",
      { receipt: RECEIPT, message_id: "seller-abc", text: TEXT, at: "2026-12-03T11:58:00.000Z" },
    ]);
    expect(captured).toEqual([{ receipt: RECEIPT, messages: [message], conversation: "1489203317" }]);
    expect(closed).toEqual([7]);
    expect(await jobFor(deps, 7)).toBeNull();
  });

  it("keeps what the conversation showed when the app didn't take the report", async () => {
    const { deps, captured, closed } = setup({
      outboxSent: async () => {
        throw new Error("The app is restarting.");
      },
    });
    await startOutbox(deps, [send()]);
    const message = seller("m1", TEXT);

    await outboxDone(deps, 7, { ok: true, message, messages: [message] }, "1489203317");

    expect(captured).toEqual([{ receipt: RECEIPT, messages: [message], conversation: "1489203317" }]);
    expect(closed).toEqual([7]);
  });

  it("reports a failure in the page's words", async () => {
    const { deps, calls, closed } = setup();
    await startOutbox(deps, [send()]);

    await outboxDone(deps, 7, { ok: false, error: "Etsy said: no", maybeSent: true });

    expect(calls.at(-1)).toEqual(["outboxFailed", { receipt: RECEIPT, error: "Etsy said: no", maybe_sent: true }]);
    expect(closed).toEqual([7]);
  });

  it("ignores a report from a tab that isn't sending", async () => {
    const { deps, calls, closed } = setup();
    await startOutbox(deps, [send()]);

    await outboxDone(deps, 9, { ok: true, message: null, messages: [] });

    expect(calls).toEqual([["claim", RECEIPT]]);
    expect(closed).toEqual([]);
  });

  it("is given up at a later poll when its tab never reports, as maybe sent", async () => {
    const { deps, calls, closed, later } = setup();
    await startOutbox(deps, [send()]);
    await jobFor(deps, 7);
    later(OUTBOX_TAB_MS);

    expect(await startOutbox(deps, [send({ receipt: 2 })])).toBe(2);

    expect(calls).toContainEqual(["outboxFailed", { receipt: RECEIPT, error: GAVE_UP, maybe_sent: true }]);
    expect(closed).toEqual([7]);
  });

  it("is given up as not sent when its page never asked for the job: nothing was pressed", async () => {
    const { deps, calls, closed, later } = setup();
    await startOutbox(deps, [send()]);
    later(OUTBOX_TAB_MS);

    await startOutbox(deps, []);

    expect(calls).toContainEqual(["outboxFailed", { receipt: RECEIPT, error: NEVER_LOADED, maybe_sent: false }]);
    expect(closed).toEqual([7]);
  });

  it("fails without a press when Chrome won't open the tab", async () => {
    const { deps, calls } = setup();
    deps.tabs.open = async () => {
      throw new Error("no window");
    };

    await startOutbox(deps, [send()]);

    expect(calls.at(-1)).toEqual([
      "outboxFailed",
      { receipt: RECEIPT, error: "Chrome didn't open Etsy: no window", maybe_sent: false },
    ]);
  });
});
