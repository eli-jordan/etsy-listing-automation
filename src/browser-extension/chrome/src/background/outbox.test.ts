// The worker's side of an approved send (ADR-0079): claim, open the tab, hand the tab its job,
// report and close; and a tab that never reports given up at a later poll.
import { describe, expect, it } from "vitest";
import { CLAIM, RECEIPT, approvedSend, fakeApp, seller } from "./fake-app";
import { GAVE_UP, NEVER_LOADED, OUTBOX_TAB_MS, STOPPED, jobFor, outboxDone, outboxPressing, outboxRunning, startOutbox, type OutboxDeps } from "./outbox";
import { ETSY } from "../etsy/send";
import { memoryStore } from "./store";

const TEXT = "Hi Hannah, your shirt is on its way!";
const send = approvedSend;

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
    etsy: ETSY,
  };
  const later = (ms: number) => (clock += ms);
  return { deps, calls, opened, closed, captured, later };
}

describe("an approved send", () => {
  it("is claimed before its tab opens, and the tab alone gets the job", async () => {
    const { deps, calls, opened } = setup();

    expect(await startOutbox(deps, [send()])).toBe(RECEIPT);

    expect(calls).toEqual([["claim", RECEIPT]]);
    expect(opened).toEqual([`https://www.etsy.com/messages/1489203317#studio-assist-outbox=${RECEIPT}`]);
    expect(await jobFor(deps, 7)).toMatchObject({ send: send(), claim: CLAIM, from: "conversation", pressed: false });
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
    const sim = { ...simulator.deps, app: fakeApp({ outboxClaim: async (receipt) => ({ claim: CLAIM, send: send({ receipt, conversation_id: null }) }) }).app, store: etsy.deps.store, etsy: "http://localhost:8100" };
    await startOutbox(etsy.deps, [send()]);

    expect(await startOutbox(sim, [send({ receipt: 9000000001, conversation_id: null })])).toBe(9000000001);

    expect(simulator.opened).toEqual(["http://localhost:8100/your/orders/sold?order_id=9000000001#studio-assist-outbox=9000000001"]);
    expect((await jobFor(sim, 7))?.from).toBe("drawer");
    expect((await jobFor(etsy.deps, 7))?.send.receipt).toBe(RECEIPT);
    expect((await jobFor(sim, 7))?.send.receipt).toBe(9000000001);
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
      { receipt: RECEIPT, claim: CLAIM, message_id: "seller-abc", text: TEXT, at: "2026-12-03T11:58:00.000Z" },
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

    expect(calls.at(-1)).toEqual(["outboxFailed", { receipt: RECEIPT, claim: CLAIM, error: "Etsy said: no", maybe_sent: true }]);
    expect(closed).toEqual([7]);
  });

  it("ignores a report from a tab that isn't sending", async () => {
    const { deps, calls, closed } = setup();
    await startOutbox(deps, [send()]);

    await outboxDone(deps, 9, { ok: true, message: null, messages: [] });

    expect(calls).toEqual([["claim", RECEIPT]]);
    expect(closed).toEqual([]);
  });

  it("is given up at a later poll when its tab pressed and never reported, as maybe sent", async () => {
    const { deps, calls, closed, later } = setup();
    await startOutbox(deps, [send()]);
    await jobFor(deps, 7);
    expect(await outboxPressing(deps, 7, CLAIM)).toBe(true);
    later(OUTBOX_TAB_MS);

    expect(await startOutbox(deps, [send({ receipt: 2 })])).toBe(2);

    expect(calls).toContainEqual(["outboxFailed", { receipt: RECEIPT, claim: CLAIM, error: GAVE_UP, maybe_sent: true }]);
    expect(closed).toEqual([7]);
  });

  it("is given up as not sent when its page took the job but never pressed", async () => {
    const { deps, calls, later } = setup();
    await startOutbox(deps, [send()]);
    await jobFor(deps, 7);
    later(OUTBOX_TAB_MS);

    await startOutbox(deps, []);

    expect(calls).toContainEqual(["outboxFailed", { receipt: RECEIPT, claim: CLAIM, error: STOPPED, maybe_sent: false }]);
  });

  it("is given up as not sent when its page never asked for the job: nothing was pressed", async () => {
    const { deps, calls, closed, later } = setup();
    await startOutbox(deps, [send()]);
    later(OUTBOX_TAB_MS);

    await startOutbox(deps, []);

    expect(calls).toContainEqual(["outboxFailed", { receipt: RECEIPT, claim: CLAIM, error: NEVER_LOADED, maybe_sent: false }]);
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
      { receipt: RECEIPT, claim: CLAIM, error: "Chrome didn't open Etsy: no window", maybe_sent: false },
    ]);
  });

  it("sends what the claim answers, not what the poll listed before the seller edited it", async () => {
    const edited = send({ text: "Hi Hannah, it shipped today." });
    const { deps } = setup({ outboxClaim: async () => ({ send: edited, claim: CLAIM }) });

    await startOutbox(deps, [send()]);

    expect((await jobFor(deps, 7))?.send).toEqual(edited);
  });

  it("goes on to the next when the app refuses the first", async () => {
    const { deps } = setup({
      outboxClaim: async (receipt) => {
        if (receipt === RECEIPT) throw new Error("This order has no approved message due to send.");
        return { send: send({ receipt }), claim: CLAIM };
      },
    });

    expect(await startOutbox(deps, [send(), send({ receipt: 2 })])).toBe(2);
  });

  it("claims one message when two polls start at once", async () => {
    const { deps, calls, opened } = setup();

    await Promise.all([startOutbox(deps, [send()]), startOutbox(deps, [send({ receipt: 2 })])]);

    expect(calls).toEqual([["claim", RECEIPT]]);
    expect(opened).toHaveLength(1);
  });

  it("hands a reloaded tab its job again, marked as pressed once the press was noted", async () => {
    const { deps } = setup();
    await startOutbox(deps, [send()]);
    await jobFor(deps, 7);

    expect(await outboxPressing(deps, 7, CLAIM)).toBe(true);

    expect(await jobFor(deps, 7)).toMatchObject({ claim: CLAIM, pressed: true });
  });

  it("lets no other tab, claim or late page note a press", async () => {
    const { deps, later } = setup();
    await startOutbox(deps, [send()]);

    expect(await outboxPressing(deps, 8, CLAIM)).toBe(false);
    expect(await outboxPressing(deps, 7, "claim-0")).toBe(false);
    later(OUTBOX_TAB_MS);
    expect(await outboxPressing(deps, 7, CLAIM)).toBe(false);
  });

  it("gives no job to a page that loads after the send is given up", async () => {
    const { deps, later } = setup();
    await startOutbox(deps, [send()]);
    later(OUTBOX_TAB_MS);

    expect(await jobFor(deps, 7)).toBeNull();
  });

  it("holds back a reload while it runs", async () => {
    const { deps } = setup();
    await startOutbox(deps, [send()]);
    expect(await outboxRunning(deps.store, deps.now())).toBe(true);

    await outboxDone(deps, 7, { ok: true, message: null, messages: [] });

    expect(await outboxRunning(deps.store, deps.now())).toBe(false);
  });

  it("tells an app that was restarting at the next poll, before the next send", async () => {
    let up = false;
    const heard: unknown[] = [];
    const { deps, closed } = setup({
      outboxSent: async (receipt, body) => {
        if (!up) throw new TypeError("Failed to fetch");
        heard.push({ receipt, ...body });
      },
    });
    await startOutbox(deps, [send()]);
    await outboxDone(deps, 7, { ok: true, message: null, messages: [] });
    expect(closed).toEqual([7]);
    expect(await startOutbox(deps, [send({ receipt: 2 })])).toBeNull();
    up = true;

    expect(await startOutbox(deps, [send({ receipt: 2 })])).toBe(2);

    expect(heard).toEqual([{ receipt: RECEIPT, claim: CLAIM, text: "" }]);
  });
});
