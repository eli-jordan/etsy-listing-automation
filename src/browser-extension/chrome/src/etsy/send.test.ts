// The send run (ADR-0080) on each of its three pages, over the synthetic fixtures with Etsy's
// side faked: Send posts the reply box into the thread, the ship-by menu opens its dialog and
// the dialog's button closes it, the drawer's Send empties the drawer.
import { afterEach, describe, expect, it } from "vitest";
import { approvedSend } from "../background/fake-app";
import { fakeConversation, fakeOrderPage, postInThread, type Answer, type FakeEtsy } from "./fake-etsy";
import { outboxReceipt, readThread } from "./page";
import { ETSY, NOT_RECORDED, PRESSED_BEFORE, TOO_LATE, runSend, sendPlace, type RunOptions, type SendFrom, type SendPage } from "./send";
import { inConversation, inOrderDrawer, inShipByDialog, sendPage } from "./send-pages";

const RECEIPT = 4271093384;
const NOW = new Date(2026, 11, 3, 12, 0);
const fast = { timeoutMs: 200, stepMs: 5, readBackMs: 200, settleMs: 100, redrawMs: 20, now: () => NOW };
const TEXT = "Hi Hannah, your shirt is on its way!\n\nThanks so much.";
const WITH_LINK = "Hi Hannah,\n\nYou can leave a review here: https://www.etsy.com/your/purchases\n\nThank you!";
const DEC_28 = 1798498740;

let etsy: FakeEtsy;
afterEach(() => etsy?.stop());

const run = (page: SendPage, over: Partial<RunOptions> = {}) =>
  runSend(document, page, { ...fast, pressedBefore: false, recordPress: async () => true, ...over });

const conversation = (over: { receipt?: number; since?: Date; text?: string } = {}) =>
  inConversation(document, { receipt: RECEIPT, text: TEXT, files: [], ...over }, fast);
const shipBy = (to = DEC_28, note: string | null = "New date: Dec 28") =>
  inShipByDialog(document, { receipt: RECEIPT, to, note }, fast);
const drawer = (receipt = RECEIPT) => inOrderDrawer(document, { receipt, text: TEXT, files: [] }, fast);

/** When the last seller message in the conversation was written. */
const lastAt = () => Date.parse(readThread(document, NOW)!.at(-1)!.at!);

describe("where a send goes from", () => {
  it("is the conversation when the app knows it, else the order's drawer, and a ship-by date the order's dialog", () => {
    expect(sendPlace(approvedSend(), ETSY)).toEqual({
      from: "conversation",
      url: `https://www.etsy.com/messages/1489203317#studio-assist-outbox=${approvedSend().receipt}`,
    });
    expect(sendPlace(approvedSend({ conversation_id: null }), "http://localhost:8100")).toEqual({
      from: "drawer",
      url: `http://localhost:8100/your/orders/sold?order_id=${approvedSend().receipt}#studio-assist-outbox=${approvedSend().receipt}`,
    });
    expect(sendPlace(approvedSend({ kind: "ship-by-extended", ship_by_to: DEC_28 }), ETSY).from).toBe("ship-by");
  });

  it("gives each place its own page", () => {
    const of = (from: SendFrom) =>
      sendPage(document, { from, send: approvedSend({ receipt: RECEIPT, ship_by_to: DEC_28 }), files: [] }, fast).unconfirmed;

    expect(of("conversation")).toMatch(/conversation didn't show/);
    expect(of("ship-by")).toMatch(/dialog stayed open/);
    expect(of("drawer")).toMatch(/order on Etsy didn.t show the message/);
  });
});

describe("the run's one press", () => {
  it("is noted before the button is pressed", async () => {
    etsy = fakeConversation();
    const pressesWhenNoted: number[] = [];

    const outcome = await run(conversation(), { recordPress: async () => (pressesWhenNoted.push(etsy.presses), true) });

    expect(pressesWhenNoted).toEqual([0]);
    expect(etsy.presses).toBe(1);
    expect(outcome.ok).toBe(true);
  });

  it("doesn't happen when it can't be noted", async () => {
    etsy = fakeConversation();

    const outcome = await run(conversation(), { recordPress: async () => false });

    expect(etsy.presses).toBe(0);
    expect(outcome).toEqual({ ok: false, error: NOT_RECORDED, maybeSent: false });
  });

  it("doesn't happen once the app has given the send up", async () => {
    etsy = fakeConversation();

    const outcome = await run(conversation(), { until: Date.now() - 1 });

    expect(etsy.presses).toBe(0);
    expect(outcome).toEqual({ ok: false, error: TOO_LATE, maybeSent: false });
  });

  it("isn't made again on a conversation that shows the earlier press went", async () => {
    etsy = fakeConversation();
    postInThread(TEXT);

    const outcome = await run(conversation({ since: new Date(lastAt()) }), { pressedBefore: true });

    expect(etsy.presses).toBe(0);
    expect(outcome).toMatchObject({ ok: true, message: { sender: "seller", text: TEXT } });
  });

  const pages: [string, () => FakeEtsy, () => SendPage][] = [
    ["the conversation", () => fakeConversation(), () => conversation({ since: NOW })],
    ["the ship-by dialog", () => fakeOrderPage(), () => shipBy()],
    ["the order's drawer", () => fakeOrderPage(), () => drawer()],
  ];

  it.each(pages)("isn't made again on %s, which can't tell whether the earlier one went", async (_name, page, adapter) => {
    etsy = page();

    const outcome = await run(adapter(), { pressedBefore: true });

    expect(etsy.presses).toBe(0);
    expect(outcome).toEqual({ ok: false, error: PRESSED_BEFORE, maybeSent: true });
  });
});

describe("sending in the conversation", () => {
  const sendAnswered = (answer: Answer) => {
    etsy = fakeConversation(answer);
    return run(conversation());
  };

  it("presses Send and takes the message the thread then shows", async () => {
    const outcome = await sendAnswered("posts");

    expect(etsy.presses).toBe(1);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.message).toMatchObject({ sender: "seller", text: TEXT });
    expect(outcome.messages).toHaveLength(4);
  });

  it("recognises its message though Etsy shows the link in it without https://", async () => {
    etsy = fakeConversation();

    const outcome = await run(conversation({ text: WITH_LINK }));

    expect(etsy.sent).toEqual([WITH_LINK]);
    expect(outcome).toMatchObject({ ok: true, message: { text: WITH_LINK.replace("https://", "") } });
  });

  it("presses nothing over an earlier try with a link that went", async () => {
    etsy = fakeConversation();
    postInThread(WITH_LINK);

    const outcome = await run(conversation({ text: WITH_LINK, since: new Date(lastAt()) }));

    expect(etsy.presses).toBe(0);
    expect(outcome.ok).toBe(true);
  });

  it("recognises its message when Etsy shows a word or two of it differently", async () => {
    etsy = fakeConversation();
    const words = `${TEXT} See https://www.etsy.com/listing/1234567890/a-very-long-title?ref=shop for the matching mug.`;
    postInThread(words.replace(/https:\S+/, "www.etsy.com/listing/1234567890/a-ve…"));

    const outcome = await run(conversation({ text: words, since: new Date(lastAt()) }));

    expect(etsy.presses).toBe(0);
    expect(outcome.ok).toBe(true);
  });

  it("doesn't take another message sent since the approval for its own", async () => {
    etsy = fakeConversation();
    postInThread("Hi Hannah, your parcel should arrive on Friday. Thanks so much.");

    const outcome = await run(conversation({ since: new Date(lastAt()) }));

    expect(etsy.sent).toEqual([TEXT]);
    expect(outcome.ok).toBe(true);
  });

  it("sends nothing on another order's conversation", async () => {
    etsy = fakeConversation();

    const outcome = await run(conversation({ receipt: 4100000001 }));

    expect(etsy.presses).toBe(0);
    expect(outcome).toEqual({
      ok: false,
      error: "This conversation is order #4271093384's, not #4100000001's.",
      maybeSent: false,
    });
  });

  it("sends nothing on a conversation that names no order", async () => {
    etsy = fakeConversation();
    document.querySelector(".buyer-info")!.remove();

    const outcome = await run(conversation());

    expect(etsy.presses).toBe(0);
    expect(outcome.ok).toBe(false);
  });

  it("sends nothing when Etsy's reply box doesn't take the message", async () => {
    etsy = fakeConversation("posts", { takesInput: false });

    const outcome = await run(conversation());

    expect(etsy.presses).toBe(0);
    expect(outcome).toMatchObject({ ok: false, maybeSent: false });
  });

  it("sends nothing over words already in the reply box", async () => {
    etsy = fakeConversation();
    document.querySelector<HTMLTextAreaElement>('textarea[placeholder="Type your reply"]')!.value = "Half a reply the seller typed";

    const outcome = await run(conversation());

    expect(etsy.presses).toBe(0);
    expect(outcome).toMatchObject({ ok: false, maybeSent: false });
  });

  it("says Etsy's words when it refuses, as not sent", async () => {
    expect(await sendAnswered("refuses")).toEqual({ ok: false, error: "Etsy said: Message could not be sent", maybeSent: false });
  });

  it("can't confirm a press the thread never shows", async () => {
    const outcome = await sendAnswered("ignores");

    expect(etsy.presses).toBe(1);
    expect(outcome).toMatchObject({ ok: false, maybeSent: true });
  });

  it("presses nothing when an earlier try's message already shows since the approval", async () => {
    etsy = fakeConversation();
    postInThread(TEXT);

    const outcome = await run(conversation({ since: new Date(lastAt() + 40_000) }));

    expect(etsy.presses).toBe(0);
    expect(outcome).toMatchObject({ ok: true, message: { sender: "seller", text: TEXT } });
  });

  it("sends again when the same words were sent before the approval", async () => {
    etsy = fakeConversation();
    postInThread(TEXT);

    const outcome = await run(conversation({ since: new Date(lastAt() + 60_000) }));

    expect(etsy.presses).toBe(1);
    expect(outcome.ok).toBe(true);
  });

  it("sends again over an earlier try Etsy marked as not sent", async () => {
    etsy = fakeConversation();
    postInThread(TEXT, "<span>Not sent. Try again</span>");

    const outcome = await run(conversation({ since: new Date(lastAt()) }));

    expect(etsy.presses).toBe(1);
    expect(outcome.ok).toBe(true);
  });

  it("counts the message once the thread shows it, though a banner came first", async () => {
    expect(await sendAnswered("refuses-then-posts")).toMatchObject({ ok: true, message: { sender: "seller", text: TEXT } });
  });

  it("takes a message Etsy marks as not sent as a refusal", async () => {
    expect(await sendAnswered("marks-unsent")).toEqual({ ok: false, error: "Etsy marked the message as not sent.", maybeSent: false });
  });

  it("doesn't take an alert already on the page as Etsy refusing the press", async () => {
    etsy = fakeConversation("ignores");
    document.body.insertAdjacentHTML("beforeend", '<div role="alert">Etsy is updating its policies</div>');

    const outcome = await run(conversation());

    expect(etsy.presses).toBe(1);
    expect(outcome).toMatchObject({ ok: false, maybeSent: true });
  });
});

describe("Etsy's loading spinners", () => {
  it("aren't taken as Etsy refusing the press, which would send it again", async () => {
    etsy = fakeConversation("ignores");
    document.addEventListener("click", () => {
      document.body.insertAdjacentHTML("beforeend", '<div role="alert">Loading</div>');
    }, { once: true });

    const outcome = await run(conversation());

    expect(etsy.presses).toBe(1);
    expect(outcome).toMatchObject({ ok: false, maybeSent: true });
  });
});

describe("moving the ship-by date", () => {
  it("picks the date, fills the note and presses Etsy's button", async () => {
    etsy = fakeOrderPage();

    const outcome = await run(shipBy());

    expect(etsy.sent).toEqual([`${DEC_28}|New date: Dec 28`]);
    expect(outcome).toEqual({ ok: true, message: null, messages: [] });
  });

  it("leaves Etsy's own note when the app has none", async () => {
    etsy = fakeOrderPage();

    await run(shipBy(DEC_28, null));

    expect(etsy.sent).toEqual([`${DEC_28}|Etsy's own note.`]);
  });

  it("presses nothing for a date Etsy doesn't offer", async () => {
    etsy = fakeOrderPage();

    const outcome = await run(shipBy(DEC_28 + 3 * 86_400));

    expect(etsy.presses).toBe(0);
    expect(outcome).toMatchObject({ ok: false, maybeSent: false });
  });

  it("presses nothing without a date", async () => {
    etsy = fakeOrderPage();

    const outcome = await run(inShipByDialog(document, { receipt: RECEIPT, to: null, note: null }, fast));

    expect(etsy.presses).toBe(0);
    expect(outcome).toEqual({ ok: false, error: "The app sent no ship-by date.", maybeSent: false });
  });

  it("can't confirm a press the dialog outlives", async () => {
    etsy = fakeOrderPage("ignores");

    expect(await run(shipBy())).toMatchObject({ ok: false, maybeSent: true });
  });
});

describe("the tab's job", () => {
  afterEach(() => sessionStorage.clear());

  it("comes from the address and stays with the tab as Etsy moves it on", () => {
    const start = new URL(`https://www.etsy.com/messages/1489203317#studio-assist-outbox=${RECEIPT}`);

    expect(outboxReceipt(start, sessionStorage)).toBe(RECEIPT);
    expect(outboxReceipt(new URL("https://www.etsy.com/messages/1489203318"), sessionStorage)).toBe(RECEIPT);
  });

  it("is nothing in the seller's own tabs", () => {
    expect(outboxReceipt(new URL("https://www.etsy.com/messages/1489203317"), sessionStorage)).toBeNull();
  });
});

describe("a buyer's first message", () => {
  it("goes from this order's drawer, in the seller's words over Etsy's link", async () => {
    etsy = fakeOrderPage();

    const outcome = await run(drawer());

    expect(etsy.sent).toEqual([TEXT]);
    expect(outcome).toEqual({ ok: true, message: null, messages: [] });
  });

  it("goes from the drawer's Reply when the order already holds a message, such as a ship-by note", async () => {
    etsy = fakeOrderPage();
    document.querySelector("#drawer-messages")!.innerHTML =
      '<div class="flag"><p>Order update</p><button type="button" class="btn btn-secondary btn-small text-left">Reply</button></div>';

    const outcome = await run(drawer());

    expect(etsy.sent).toEqual([TEXT]);
    expect(outcome).toEqual({ ok: true, message: null, messages: [] });
  });

  it("waits for the drawer's button, which Etsy shows after the order's row", async () => {
    etsy = fakeOrderPage();
    const drawerPanel = document.querySelector(".order-drawer")!;
    const messages = document.querySelector("#drawer-messages")!;
    messages.remove();
    setTimeout(() => drawerPanel.append(messages), 30);

    const outcome = await run(drawer());

    expect(etsy.sent).toEqual([TEXT]);
    expect(outcome).toEqual({ ok: true, message: null, messages: [] });
  });

  it("sends nothing for an order the page doesn't show", async () => {
    etsy = fakeOrderPage();

    const outcome = await run(drawer(4100000009));

    expect(etsy.presses).toBe(0);
    expect(outcome).toMatchObject({ ok: false, maybeSent: false });
  });

  it("can't confirm a send the drawer doesn't show", async () => {
    etsy = fakeOrderPage("posts", { showsSent: false });

    expect(await run(drawer())).toMatchObject({ ok: false, maybeSent: true });
  });

  it("can't confirm a press the reply box outlives", async () => {
    etsy = fakeOrderPage("ignores");

    expect(await run(drawer())).toMatchObject({ ok: false, maybeSent: true });
  });

  it("counts a send whose alert came just before the reply box went", async () => {
    etsy = fakeOrderPage("refuses-then-posts");

    expect(await run(drawer())).toEqual({ ok: true, message: null, messages: [] });
  });
});
