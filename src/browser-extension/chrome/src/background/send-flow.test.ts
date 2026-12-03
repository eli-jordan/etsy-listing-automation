import { describe, expect, it, vi } from "vitest";
import { NotCustomOrder } from "../api";
import { RECEIPT, buyer, fakeApp, seller } from "./fake-app";
import { INSERT_MS, KEPT_MS, sendFlow, type SendFlow, type SendFlowDeps } from "./send-flow";
import { memoryStore } from "./store";

/** A send flow on a memory store and a clock the test moves. */
function setup(over: Partial<SendFlowDeps> = {}) {
  const clock = { t: 1_000_000 };
  const { app, calls } = fakeApp();
  const deps = { app, store: memoryStore(), now: () => clock.t, ...over };
  return { flow: sendFlow(deps), deps, calls, clock };
}

const sends = (calls: [string, unknown][]) =>
  calls.filter(([name]) => name === "sent").map(([, body]) => body as { message_id: string; kind: string | null });

describe("capturing a conversation", () => {
  it("reports what the page shows, and its count for the zero-capture alert", async () => {
    const { flow, calls } = setup();

    await flow.captured(RECEIPT, [buyer("1"), seller("s1")]);
    await flow.captured(null, []);

    expect(calls).toEqual([
      ["health", { page: "conversation", messages: 2 }],
      ["messages", { receipt: RECEIPT, messages: [buyer("1"), seller("s1")] }],
      ["health", { page: "conversation", messages: 0 }],
    ]);
  });

  it("reports the seller's message after Insert proof as that proof, before the capture", async () => {
    const { flow, calls } = setup();
    await flow.insertStarted(RECEIPT, [buyer("1"), seller("s1")]);
    await flow.insertEnded(RECEIPT, "proof", true);
    calls.length = 0;

    const proof = { ...seller("s2", "Here is the proof"), at: "2026-12-03T11:05:00.000Z" };
    const report = await flow.captured(RECEIPT, [buyer("1"), seller("s1"), proof]);

    expect(calls.slice(1)).toEqual([
      ["sent", { receipt: RECEIPT, message_id: "s2", kind: "proof", text: "Here is the proof", at: proof.at }],
      ["messages", { receipt: RECEIPT, messages: [buyer("1"), seller("s1"), proof] }],
    ]);
    expect(report.sent).toEqual([{ id: "s2", kind: "proof" }]);

    calls.length = 0;
    await flow.captured(RECEIPT, [buyer("1"), seller("s1"), proof, seller("s3")]);
    expect(calls[1]).toEqual(["sent", { receipt: RECEIPT, message_id: "s3", kind: null, text: "ok", at: null }]);
  });

  it("treats the seller messages it first sees as history, not as new sends", async () => {
    const { flow, calls } = setup();
    await flow.captured(RECEIPT, [seller("s1"), buyer("1")]);
    expect(calls.map(([name]) => name)).toEqual(["health", "messages"]);
  });

  it("keeps a send it couldn't report, to report it next time", async () => {
    const store = memoryStore();
    await sendFlow({ app: fakeApp().app, store }).captured(RECEIPT, [seller("s1")]);
    const down = fakeApp({
      sent: async () => {
        throw new Error("not reachable");
      },
    });
    await expect(sendFlow({ app: down.app, store }).captured(RECEIPT, [seller("s1"), seller("s2")])).rejects.toThrow();

    const { app, calls } = fakeApp();
    await sendFlow({ app, store }).captured(RECEIPT, [seller("s1"), seller("s2")]);
    expect(sends(calls)).toHaveLength(1);
  });

  it("says when the conversation's order isn't a custom order", async () => {
    const notCustom = async () => {
      throw new NotCustomOrder("404");
    };
    const { app } = fakeApp({ messages: notCustom });
    const { flow } = setup({ app });
    expect(await flow.captured(RECEIPT, [buyer("1")])).toMatchObject({ notCustom: true });
  });
});

describe("the send flow", () => {
  it("offers the hand-off's kind for two hours, then forgets it", async () => {
    const { flow, clock } = setup();
    await flow.handedOff(RECEIPT, "proof");

    clock.t += KEPT_MS - 1;
    expect(await flow.kindFor(RECEIPT)).toBe("proof");
    expect(await flow.kindFor(RECEIPT + 1)).toBeUndefined();
    clock.t += 1;
    expect(await flow.kindFor(RECEIPT)).toBeUndefined();
  });

  it("ends the hand-off once its send is captured, whichever capture finds it", async () => {
    const { flow, deps } = setup();
    await flow.handedOff(RECEIPT, "proof");
    await flow.insertStarted(RECEIPT, [seller("s1")]);
    await flow.insertEnded(RECEIPT, "proof", true);

    // The hourly check's background tab, not the panel, sees the Send.
    const hourly = sendFlow({ app: fakeApp().app, store: deps.store, now: deps.now });
    const report = await hourly.captured(RECEIPT, [seller("s1"), seller("s2")]);

    expect(report.sent).toEqual([{ id: "s2", kind: "proof" }]);
    expect(await flow.kindFor(RECEIPT)).toBeUndefined();
  });

  it("keeps the hand-off when the seller sends a message of their own", async () => {
    const { flow, calls } = setup();
    await flow.handedOff(RECEIPT, "proof");
    await flow.captured(RECEIPT, [seller("s1")]);

    await flow.captured(RECEIPT, [seller("s1"), seller("s2")]);

    expect(sends(calls)).toMatchObject([{ message_id: "s2", kind: null }]);
    expect(await flow.kindFor(RECEIPT)).toBe("proof");
  });

  it("captures the thread as the insert starts, so the messages already there are history", async () => {
    const { flow, calls } = setup();

    // Never captured before: without the capture, s1 would be taken for the proof's Send.
    await flow.insertStarted(RECEIPT, [buyer("1"), seller("s1")]);
    await flow.insertEnded(RECEIPT, "proof", true);
    await flow.captured(RECEIPT, [buyer("1"), seller("s1"), seller("s2")]);

    expect(calls.map(([name]) => name).slice(0, 2)).toEqual(["health", "messages"]);
    expect(sends(calls)).toMatchObject([{ message_id: "s2", kind: "proof" }]);
  });

  it("starts no insert when that capture fails", async () => {
    const down = fakeApp({
      health: async () => {
        throw new TypeError("Failed to fetch");
      },
    });
    const { flow } = setup({ app: down.app });

    await expect(flow.insertStarted(RECEIPT, [seller("s1")])).rejects.toThrow("Failed to fetch");
    expect(await flow.inserting()).toBe(false);
  });

  it("holds back a reload while an insert runs, until it ends or a minute passes", async () => {
    const { flow, clock } = setup();
    expect(await flow.inserting()).toBe(false);

    await flow.insertStarted(RECEIPT, []);
    expect(await flow.inserting()).toBe(true);
    await flow.insertEnded(RECEIPT, "proof", false);
    expect(await flow.inserting()).toBe(false);

    await flow.insertStarted(RECEIPT, []);
    clock.t += INSERT_MS;
    expect(await flow.inserting()).toBe(false);
  });

  it.each([
    ["undone", async (flow: SendFlow) => {
      await flow.insertEnded(RECEIPT, "proof", true);
      await flow.undone(RECEIPT);
    }],
    ["failed", async (flow: SendFlow) => flow.insertEnded(RECEIPT, "proof", false)],
  ])("takes the seller's next message as their own after an insert that %s", async (_, end) => {
    const { flow, calls } = setup();
    await flow.insertStarted(RECEIPT, [seller("s1")]);
    await end(flow);

    await flow.captured(RECEIPT, [seller("s1"), seller("s2")]);

    expect(sends(calls)).toMatchObject([{ message_id: "s2", kind: null }]);
  });

  it("forgets an insert the seller never sent", async () => {
    const { flow, calls, clock } = setup();
    await flow.insertStarted(RECEIPT, [seller("s1")]);
    await flow.insertEnded(RECEIPT, "proof", true);

    clock.t += KEPT_MS;
    await flow.captured(RECEIPT, [seller("s1"), seller("s2")]);

    expect(sends(calls)).toMatchObject([{ message_id: "s2", kind: null }]);
  });

  it("counts an insert for one Send only", async () => {
    const { flow, calls } = setup();
    await flow.insertStarted(RECEIPT, [seller("s1")]);
    await flow.insertEnded(RECEIPT, "proof", true);

    await flow.captured(RECEIPT, [seller("s1"), seller("s2"), seller("s3")]);

    expect(sends(calls)).toMatchObject([
      { message_id: "s2", kind: "proof" },
      { message_id: "s3", kind: null },
    ]);
  });
});

describe("photos the buyer attached", () => {
  const url = "https://i.etsystatic.com/biscuit-daylight_fullxfull.jpg";
  const other = "https://i.etsystatic.com/gone.jpg";

  it("downloads each one the app asks for and posts it, past one that fails", async () => {
    const { app, calls } = fakeApp({
      messages: async (body) => ({
        recorded: body.messages.map((m) => m.id),
        duplicates: [],
        classify_run: null,
        attachments: [
          { message_id: "1", url: other },
          { message_id: "1", url },
        ],
      }),
    });
    const download = vi.fn(async (wanted: string) => {
      if (wanted === other) throw new Error("HTTP 404");
      return new Blob(["jpeg"]);
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    await sendFlow({ app, store: memoryStore(), download }).captured(RECEIPT, [
      { ...buyer("1", ""), attachments: [other, url] },
    ]);

    expect(download.mock.calls.map(([wanted]) => wanted)).toEqual([other, url]);
    expect(calls.filter(([name]) => name === "attachment")).toEqual([
      ["attachment", { receipt: RECEIPT, messageId: "1", url }],
    ]);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});
