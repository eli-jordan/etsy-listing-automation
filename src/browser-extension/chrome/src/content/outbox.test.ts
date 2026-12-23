// The tab's side of an approved send, against the worker's own outbox and Etsy's pages faked:
// the job runs once however often Etsy rewrites the address, and a page that reloads after the
// press never presses again.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OutboxSend } from "../api";
import { CLAIM, RECEIPT, approvedSend, fakeApp } from "../background/fake-app";
import { jobFor, outboxDone, outboxPressing, startOutbox, type OutboxDeps } from "../background/outbox";
import { memoryStore } from "../background/store";
import { fakeConversation, fakeOrderPage, postInThread, type FakeEtsy } from "../etsy/fake-etsy";
import { ETSY, PRESSED_BEFORE } from "../etsy/send";
import type { Request } from "../messages";
import { runOutboxJob } from "./outbox";

const ask = vi.hoisted(() => vi.fn());
vi.mock("../messages", () => ({ ask }));

const TAB = 7;
const NOW = new Date(2026, 11, 3, 12, 0);
const fast = { timeoutMs: 200, stepMs: 5, readBackMs: 200, settleMs: 100, now: () => NOW };
const DEC_28 = 1798498740;
const CONVERSATION = "/messages/1489203317";
const ORDER = `/your/orders/sold?order_id=${RECEIPT}`;
/** Approved before anything in the fixture's conversation was written. */
const APPROVED = 1;

let etsy: FakeEtsy;

/** The worker, with its outbox sending `send` to this tab. A page that reloads never reports,
 * so `reports` is off while the page that pressed is the one a reload ends. */
async function worker(send: OutboxSend) {
  const { app, calls } = fakeApp({ outboxClaim: async () => ({ send, claim: CLAIM }) });
  const deps: OutboxDeps = {
    app,
    store: memoryStore(),
    now: Date.now,
    tabs: { open: async () => TAB, close: async () => {} },
    capture: async () => {},
    etsy: ETSY,
  };
  const tab = { reports: true };
  ask.mockImplementation(async (request: Request) => {
    if (request.type === "outboxJob") {
      const job = await jobFor(deps, TAB);
      return { ok: true, job: job && { ...job, files: [] } };
    }
    if (request.type === "outboxPressing") return { ok: await outboxPressing(deps, TAB, request.claim) };
    if (request.type === "outboxDone" && tab.reports) await outboxDone(deps, TAB, request.outcome, request.conversation);
    return { ok: true };
  });
  await startOutbox(deps, [send]);
  return { calls, tab };
}

/** Runs the job on a page that reloads once its button is pressed: the first load's report
 * never comes, and the job runs again on the fresh page. */
async function reloadAfterThePress(send: OutboxSend, onReload = () => {}) {
  const { calls, tab } = await worker(send);
  tab.reports = false;
  await runOutboxJob(fast);
  const pressedFirst = etsy.presses;
  etsy.reload();
  onReload();
  tab.reports = true;
  await runOutboxJob(fast);
  return { calls, pressedFirst };
}

afterEach(() => {
  etsy?.stop();
  vi.clearAllMocks();
  history.replaceState(null, "", "/");
});

describe("a tab's send", () => {
  it("runs once while Etsy rewrites the address mid-send", async () => {
    etsy = fakeConversation();
    history.replaceState(null, "", CONVERSATION);
    const { calls } = await worker(approvedSend({ since: APPROVED }));

    await Promise.all([runOutboxJob(fast), runOutboxJob(fast)]);

    expect(etsy.presses).toBe(1);
    expect(calls.at(-1)).toMatchObject(["outboxSent", { receipt: RECEIPT, claim: CLAIM, text: approvedSend().text }]);
  });

  it("goes from the buyer's conversation once the order's drawer shows one, though the app didn't know it", async () => {
    etsy = fakeOrderPage();
    history.replaceState(null, "", ORDER);
    document.querySelector("#drawer-messages")!.innerHTML =
      '<a href="/conversations/1489203317">Dec 23, 2026</a><pre class="note">Your ship-by date moved</pre><button type="button">Reply</button>';
    const { calls } = await worker(approvedSend({ since: APPROVED, conversation_id: null }));
    const go = vi.fn();

    await runOutboxJob({ ...fast, go });

    expect(go).toHaveBeenCalledWith(`/messages/1489203317#studio-assist-outbox=${RECEIPT}`);
    expect(etsy.presses).toBe(0);
    expect(calls.some(([name]) => name === "outboxSent" || name === "outboxFailed")).toBe(false);

    etsy.stop();
    etsy = fakeConversation();
    history.replaceState(null, "", CONVERSATION);
    await runOutboxJob(fast);

    expect(etsy.presses).toBe(1);
    expect(etsy.sent).toEqual([approvedSend().text]);
    expect(calls.at(-1)).toMatchObject(["outboxSent", { receipt: RECEIPT, claim: CLAIM, text: approvedSend().text }]);
  });

  it("reports a job the app couldn't hand over as not sent, rather than leaving it to time out", async () => {
    const done: unknown[] = [];
    ask.mockImplementation(async (request: Request) => {
      if (request.type === "outboxJob") return { ok: false, error: "/api/mockup-preview: HTTP 500" };
      done.push(request);
      return { ok: true };
    });

    await runOutboxJob(fast);

    expect(done).toEqual([
      { type: "outboxDone", outcome: { ok: false, error: "/api/mockup-preview: HTTP 500", maybeSent: false }, conversation: null },
    ]);
  });
});

describe("a page that reloads after the press", () => {
  const pages: [string, () => FakeEtsy, string, OutboxSend][] = [
    ["the conversation", () => fakeConversation("ignores"), CONVERSATION, approvedSend({ since: APPROVED })],
    ["the ship-by dialog", () => fakeOrderPage("ignores"), ORDER, approvedSend({ kind: "ship-by-extended", ship_by_to: DEC_28 })],
    ["the order's drawer", () => fakeOrderPage("ignores"), ORDER, approvedSend({ conversation_id: null })],
  ];

  it.each(pages)("never presses again on %s, and reports it may have gone", async (_name, page, path, send) => {
    etsy = page();
    history.replaceState(null, "", path);

    const { calls, pressedFirst } = await reloadAfterThePress(send);

    expect(pressedFirst).toBe(1);
    expect(etsy.presses).toBe(1);
    expect(calls.at(-1)).toEqual(["outboxFailed", { receipt: RECEIPT, claim: CLAIM, error: PRESSED_BEFORE, maybe_sent: true }]);
  });

  it("counts it sent when the conversation then shows the message", async () => {
    etsy = fakeConversation("ignores");
    history.replaceState(null, "", CONVERSATION);
    const send = approvedSend({ since: APPROVED });

    const { calls } = await reloadAfterThePress(send, () => postInThread(send.text));

    expect(etsy.presses).toBe(1);
    expect(calls.at(-1)).toMatchObject(["outboxSent", { receipt: RECEIPT, claim: CLAIM, text: send.text }]);
  });
});
