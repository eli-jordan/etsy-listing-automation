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

/** Etsy shows message times to the minute; these are minutes past 11:00 on Dec 3. */
const minute = (m: number) => new Date(Date.UTC(2026, 11, 3, 11, m)).toISOString();
const sellerAt = (id: string, m: number, text = "ok") => ({ ...seller(id, text), at: minute(m) });
const s1 = sellerAt("s1", 0);
const s2 = sellerAt("s2", 5);
const s3 = sellerAt("s3", 10);
/** A shipping note from weeks before, which Etsy renders only once the seller scrolls up. */
const nov8 = { ...seller("seller-nov8", "Shipped today!"), at: "2026-11-08T15:30:00.000Z" };

const sends = (calls: [string, unknown][]) =>
  calls.filter(([name]) => name === "sent").map(([, body]) => body as { message_id: string; kind: string | null });

describe("capturing a conversation", () => {
  it("passes the conversation's id for the app to open on a phone", async () => {
    const { app, calls } = fakeApp();
    await sendFlow({ app, store: memoryStore() }).captured(RECEIPT, [buyer("1")], "1489203317");
    expect(calls.at(-1)).toEqual([
      "messages",
      { receipt: RECEIPT, messages: [buyer("1")], conversation_id: 1489203317, history_complete: false },
    ]);
  });

  it("reports what the page shows, and its count for the zero-capture alert", async () => {
    const { flow, calls } = setup();

    await flow.captured(RECEIPT, [buyer("1"), s1]);
    await flow.captured(null, []);

    expect(calls).toEqual([
      ["health", { page: "conversation", messages: 2 }],
      ["messages", { receipt: RECEIPT, messages: [buyer("1"), s1], conversation_id: null, history_complete: false }],
      ["health", { page: "conversation", messages: 0 }],
    ]);
  });

  it("reports the seller's message after Insert proof as that proof, before the capture", async () => {
    const { flow, calls } = setup();
    await flow.insertStarted(RECEIPT, [buyer("1"), s1]);
    await flow.insertEnded(RECEIPT, "proof", true);
    calls.length = 0;

    const proof = { ...seller("s2", "Here is the proof"), at: "2026-12-03T11:05:00.000Z" };
    const report = await flow.captured(RECEIPT, [buyer("1"), s1, proof]);

    expect(calls.slice(1)).toEqual([
      ["sent", { receipt: RECEIPT, message_id: "s2", kind: "proof", text: "Here is the proof", at: proof.at }],
      ["messages", { receipt: RECEIPT, messages: [buyer("1"), s1, proof], conversation_id: null, history_complete: false }],
    ]);
    expect(report.sent).toEqual([{ id: "s2", kind: "proof" }]);

    calls.length = 0;
    await flow.captured(RECEIPT, [buyer("1"), s1, proof, s3]);
    expect(calls[1]).toEqual(["sent", { receipt: RECEIPT, message_id: "s3", kind: null, text: "ok", at: s3.at }]);
  });

  it("treats the seller messages it first sees as history, not as new sends", async () => {
    const { flow, calls } = setup();
    await flow.captured(RECEIPT, [s1, buyer("1")]);
    expect(calls.map(([name]) => name)).toEqual(["health", "messages"]);
  });

  it("reports the first message of a conversation that had none as the inserted proof", async () => {
    const { flow, calls, clock } = setup();
    clock.t = Date.parse(minute(1)) + 20_000;
    await flow.insertStarted(RECEIPT, []);
    await flow.insertEnded(RECEIPT, "proof", true);

    const proof = { ...seller("s9", "Here is the proof"), at: minute(1) };
    await flow.captured(RECEIPT, [proof]);

    expect(sends(calls)).toMatchObject([{ message_id: "s9", kind: "proof" }]);
  });

  it("keeps a send it couldn't report, to report it next time", async () => {
    const store = memoryStore();
    await sendFlow({ app: fakeApp().app, store }).captured(RECEIPT, [s1]);
    const down = fakeApp({
      sent: async () => {
        throw new Error("not reachable");
      },
    });
    await expect(sendFlow({ app: down.app, store }).captured(RECEIPT, [s1, s2])).rejects.toThrow();

    const { app, calls } = fakeApp();
    await sendFlow({ app, store }).captured(RECEIPT, [s1, s2]);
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
    await flow.insertStarted(RECEIPT, [s1]);
    await flow.insertEnded(RECEIPT, "proof", true);

    // The hourly check's background tab, not the panel, sees the Send.
    const hourly = sendFlow({ app: fakeApp().app, store: deps.store, now: deps.now });
    const report = await hourly.captured(RECEIPT, [s1, s2]);

    expect(report.sent).toEqual([{ id: "s2", kind: "proof" }]);
    expect(await flow.kindFor(RECEIPT)).toBeUndefined();
  });

  it("keeps the hand-off when the seller sends a message of their own", async () => {
    const { flow, calls } = setup();
    await flow.handedOff(RECEIPT, "proof");
    await flow.captured(RECEIPT, [s1]);

    await flow.captured(RECEIPT, [s1, s2]);

    expect(sends(calls)).toMatchObject([{ message_id: "s2", kind: null }]);
    expect(await flow.kindFor(RECEIPT)).toBe("proof");
  });

  it("captures the thread as the insert starts, so the messages already there are history", async () => {
    const { flow, calls } = setup();

    // Never captured before: without the capture, s1 would be taken for the proof's Send.
    await flow.insertStarted(RECEIPT, [buyer("1"), s1]);
    await flow.insertEnded(RECEIPT, "proof", true);
    await flow.captured(RECEIPT, [buyer("1"), s1, s2]);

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

    await expect(flow.insertStarted(RECEIPT, [s1])).rejects.toThrow("Failed to fetch");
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
    await flow.insertStarted(RECEIPT, [s1]);
    await end(flow);

    await flow.captured(RECEIPT, [s1, s2]);

    expect(sends(calls)).toMatchObject([{ message_id: "s2", kind: null }]);
  });

  it("forgets an insert the seller never sent", async () => {
    const { flow, calls, clock } = setup();
    await flow.insertStarted(RECEIPT, [s1]);
    await flow.insertEnded(RECEIPT, "proof", true);

    clock.t += KEPT_MS;
    await flow.captured(RECEIPT, [s1, s2]);

    expect(sends(calls)).toMatchObject([{ message_id: "s2", kind: null }]);
  });

  it("counts an insert for one Send only", async () => {
    const { flow, calls } = setup();
    await flow.insertStarted(RECEIPT, [s1]);
    await flow.insertEnded(RECEIPT, "proof", true);

    await flow.captured(RECEIPT, [s1, s2, s3]);

    expect(sends(calls)).toMatchObject([
      { message_id: "s2", kind: "proof" },
      { message_id: "s3", kind: null },
    ]);
  });
});

describe("telling a new send from history", () => {
  it("takes an older message that appears on scroll for history", async () => {
    const { flow, calls } = setup();
    await flow.captured(RECEIPT, [buyer("1"), s1, s2]);

    const report = await flow.captured(RECEIPT, [nov8, buyer("1"), s1, s2]);

    expect(sends(calls)).toEqual([]);
    expect(report.sent).toEqual([]);
    expect(calls.at(-1)).toEqual(["messages", { receipt: RECEIPT, messages: [nov8, buyer("1"), s1, s2], conversation_id: null, history_complete: false }]);
  });

  it("takes a known message whose id changed for history", async () => {
    const { flow, calls } = setup();
    await flow.captured(RECEIPT, [s1, buyer("1"), s2]);

    // Its shown day or time read differently, so it hashed to another id.
    await flow.captured(RECEIPT, [{ ...s1, id: "s1-relabelled" }, buyer("1"), { ...s2, id: "s2-relabelled" }]);

    expect(sends(calls)).toEqual([]);
  });

  it("takes a message it can't date for history", async () => {
    const { flow, calls } = setup();
    await flow.captured(RECEIPT, [s1]);

    await flow.captured(RECEIPT, [s1, seller("s2")]);

    expect(sends(calls)).toEqual([]);
  });

  it("reports a newer message the seller typed by hand", async () => {
    const { flow, calls } = setup();
    await flow.captured(RECEIPT, [buyer("1"), s1]);

    await flow.captured(RECEIPT, [nov8, buyer("1"), s1, s2]);

    expect(sends(calls)).toEqual([{ receipt: RECEIPT, message_id: "s2", kind: null, text: "ok", at: s2.at }]);
  });

  it("reports a message sent in the same minute as the last one it saw", async () => {
    const { flow, calls } = setup();
    const question = { ...buyer("2", "Can you do blue?"), at: minute(5) };
    await flow.captured(RECEIPT, [s1, question]);

    const yes = sellerAt("s2", 5, "Yes!");
    await flow.captured(RECEIPT, [s1, question, yes]);
    const more = sellerAt("s3", 5, "Proof soon");
    await flow.captured(RECEIPT, [s1, question, { ...yes, id: "s2-relabelled" }, more]);

    expect(sends(calls)).toMatchObject([{ message_id: "s2" }, { message_id: "s3" }]);
  });

  it("gives the insert to the proof's Send, not to an older message loaded with it", async () => {
    const { flow, calls } = setup();
    await flow.insertStarted(RECEIPT, [buyer("1"), s1]);
    await flow.insertEnded(RECEIPT, "proof", true);

    const proof = sellerAt("s2", 5, "Here is the proof");
    const report = await flow.captured(RECEIPT, [nov8, buyer("1"), s1, proof]);

    expect(report.sent).toEqual([{ id: "s2", kind: "proof" }]);
    expect(sends(calls)).toHaveLength(1);
  });

  it("finds the proof's Send on a thread an earlier build captured", async () => {
    const store = memoryStore();
    await store.set(`seen:${RECEIPT}`, ["s1"]);
    await store.set(`inserted:${RECEIPT}`, { kind: "proof", at: Date.now() });
    const { app, calls } = fakeApp();

    await sendFlow({ app, store }).captured(RECEIPT, [nov8, s1, s2]);

    expect(sends(calls)).toMatchObject([{ message_id: "s2", kind: "proof" }]);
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
