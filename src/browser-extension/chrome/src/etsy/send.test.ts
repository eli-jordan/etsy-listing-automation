// Sending an approved message (ADR-0079) against the synthetic conversation and order pages,
// with Etsy's side faked: Send posts the reply box into the thread, the ship-by menu opens
// its dialog and the dialog's button closes it.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import conversation from "./fixtures/conversation.html?raw";
import orderPage from "./fixtures/order-ship-by.html?raw";
import { outboxReceipt, readThread } from "./page";
import { sendInConversation, sendShipBy, sendFromOrder } from "./send";

const RECEIPT = 4271093384;
const NOW = new Date(2026, 11, 3, 12, 0);
const fast = { timeoutMs: 200, stepMs: 5, readBackMs: 200, settleMs: 100, now: () => NOW };
const TEXT = "Hi Hannah, your shirt is on its way!\n\nThanks so much.";
const DEC_28 = 1798498740;

type Etsy = "posts" | "refuses" | "ignores" | "refuses-then-posts" | "marks-unsent";
let pressedSend: number;

const replyBox = () => document.querySelector<HTMLTextAreaElement>('textarea[placeholder="Type your reply"]')!;

/** A seller message in the thread, as Etsy renders one, with whatever Etsy shows beside it. */
function postInThread(words: string, beside = "") {
  const row = document.createElement("div");
  row.className = "wt-display-flex-xs wt-justify-content-flex-end";
  row.innerHTML = `<div class="wt-rounded"><span class="screen-reader-only">Message:</span><div class="wt-text-body-01"></div></div>${beside}<p class="timestamp-color">11:58 AM</p>`;
  row.querySelector(".wt-text-body-01")!.textContent = words;
  document.querySelector(".scrolling-message-list")!.append(row);
}

const refusal = () => document.body.insertAdjacentHTML("beforeend", '<div role="alert">Message could not be sent</div>');

/** Etsy's Send: posts the reply box into the thread as the seller's message, refuses with its
 * alert banner, does nothing, shows a banner and posts it anyway, or posts it marked as not
 * sent. */
function conversationPage(etsy: Etsy = "posts") {
  document.body.innerHTML = conversation;
  pressedSend = 0;
  const send = [...document.querySelectorAll("button")].find((b) => b.textContent === "Send")!;
  send.addEventListener("click", () => {
    pressedSend++;
    const words = replyBox().value;
    if (etsy === "refuses" || etsy === "refuses-then-posts") refusal();
    if (etsy === "posts") postInThread(words);
    if (etsy === "refuses-then-posts") setTimeout(() => postInThread(words), 20);
    if (etsy === "marks-unsent") postInThread(words, "<span>Not sent. Try again</span>");
    if (etsy !== "ignores" && etsy !== "refuses") replyBox().value = "";
  });
}

describe("sending in the conversation", () => {
  it("presses Send and takes the message the thread then shows", async () => {
    conversationPage();

    const outcome = await sendInConversation(document, { receipt: RECEIPT, text: TEXT, files: [] }, fast);

    expect(pressedSend).toBe(1);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.message).toMatchObject({ sender: "seller", text: TEXT });
    expect(outcome.messages).toHaveLength(4);
  });

  it("sends nothing on another order's conversation", async () => {
    conversationPage();

    const outcome = await sendInConversation(document, { receipt: 4100000001, text: TEXT, files: [] }, fast);

    expect(pressedSend).toBe(0);
    expect(outcome).toEqual({
      ok: false,
      error: "This conversation is order #4271093384's, not #4100000001's.",
      maybeSent: false,
    });
  });

  it("sends nothing on a conversation that names no order", async () => {
    conversationPage();
    document.querySelector(".buyer-info")!.remove();

    const outcome = await sendInConversation(document, { receipt: RECEIPT, text: TEXT, files: [] }, fast);

    expect(pressedSend).toBe(0);
    expect(outcome.ok).toBe(false);
  });

  it("sends nothing over words already in the reply box", async () => {
    conversationPage();
    replyBox().value = "Half a reply the seller typed";

    const outcome = await sendInConversation(document, { receipt: RECEIPT, text: TEXT, files: [] }, fast);

    expect(pressedSend).toBe(0);
    expect(outcome).toMatchObject({ ok: false, maybeSent: false });
  });

  it("says Etsy's words when it refuses, as not sent", async () => {
    conversationPage("refuses");

    const outcome = await sendInConversation(document, { receipt: RECEIPT, text: TEXT, files: [] }, fast);

    expect(outcome).toEqual({ ok: false, error: "Etsy said: Message could not be sent", maybeSent: false });
  });

  it("can't confirm a press the thread never shows", async () => {
    conversationPage("ignores");

    const outcome = await sendInConversation(document, { receipt: RECEIPT, text: TEXT, files: [] }, fast);

    expect(pressedSend).toBe(1);
    expect(outcome).toMatchObject({ ok: false, maybeSent: true });
  });

  it("presses nothing when an earlier try's message already shows since the approval", async () => {
    conversationPage();
    postInThread(TEXT);
    const at = Date.parse(readThread(document, NOW)!.at(-1)!.at!);

    const outcome = await sendInConversation(document, { receipt: RECEIPT, text: TEXT, files: [], since: new Date(at + 40_000) }, fast);

    expect(pressedSend).toBe(0);
    expect(outcome).toMatchObject({ ok: true, message: { sender: "seller", text: TEXT } });
  });

  it("sends again when the same words were sent before the approval", async () => {
    conversationPage();
    postInThread(TEXT);
    const at = Date.parse(readThread(document, NOW)!.at(-1)!.at!);

    const outcome = await sendInConversation(document, { receipt: RECEIPT, text: TEXT, files: [], since: new Date(at + 60_000) }, fast);

    expect(pressedSend).toBe(1);
    expect(outcome.ok).toBe(true);
  });

  it("sends again over an earlier try Etsy marked as not sent", async () => {
    conversationPage();
    postInThread(TEXT, "<span>Not sent. Try again</span>");
    const at = Date.parse(readThread(document, NOW)!.at(-1)!.at!);

    const outcome = await sendInConversation(document, { receipt: RECEIPT, text: TEXT, files: [], since: new Date(at) }, fast);

    expect(pressedSend).toBe(1);
    expect(outcome.ok).toBe(true);
  });

  it("counts the message once the thread shows it, though a banner came first", async () => {
    conversationPage("refuses-then-posts");

    const outcome = await sendInConversation(document, { receipt: RECEIPT, text: TEXT, files: [] }, fast);

    expect(outcome).toMatchObject({ ok: true, message: { sender: "seller", text: TEXT } });
  });

  it("takes a message Etsy marks as not sent as a refusal", async () => {
    conversationPage("marks-unsent");

    const outcome = await sendInConversation(document, { receipt: RECEIPT, text: TEXT, files: [] }, fast);

    expect(outcome).toEqual({ ok: false, error: "Etsy marked the message as not sent.", maybeSent: false });
  });

  it("presses nothing once the app has given the send up", async () => {
    conversationPage();

    const outcome = await sendInConversation(document, { receipt: RECEIPT, text: TEXT, files: [] }, { ...fast, until: Date.now() - 1 });

    expect(pressedSend).toBe(0);
    expect(outcome).toMatchObject({ ok: false, maybeSent: false });
  });

  it("doesn't take an alert already on the page as Etsy refusing the press", async () => {
    conversationPage("ignores");
    document.body.insertAdjacentHTML("beforeend", '<div role="alert">Etsy is updating its policies</div>');

    const outcome = await sendInConversation(document, { receipt: RECEIPT, text: TEXT, files: [] }, fast);

    expect(pressedSend).toBe(1);
    expect(outcome).toMatchObject({ ok: false, maybeSent: true });
  });
});

describe("moving the ship-by date", () => {
  let submitted: string[];
  let etsy: AbortController;

  afterEach(() => etsy.abort());

  beforeEach(() => {
    etsy = new AbortController();
    const { signal } = etsy;
    document.body.innerHTML = orderPage;
    submitted = [];
    const clone = (id: string) => document.querySelector<HTMLTemplateElement>(`#${id}`)!.content.cloneNode(true);
    document.body.addEventListener("click", (event) => {
      const el = event.target as HTMLElement;
      if (el.getAttribute("aria-label") === "Order actions") {
        document.querySelector("#drawer-menu")!.replaceChildren(clone("drawer-items"));
      } else if (el.getAttribute("role") === "menuitem") {
        document.querySelector("#wt-modal-container")!.replaceChildren(clone("dialog"));
      }
    }, { signal });
    document.body.addEventListener("submit", (event) => {
      event.preventDefault();
      const form = event.target as HTMLFormElement;
      submitted.push(`${form.querySelector("select")!.value}|${form.querySelector("textarea")!.value}`);
      document.querySelector("#wt-modal-container")!.replaceChildren();
    }, { signal });
  });

  it("picks the date, fills the note and presses Etsy's button", async () => {
    const outcome = await sendShipBy(document, { receipt: RECEIPT, to: DEC_28, note: "New date: Dec 28" }, fast);

    expect(submitted).toEqual([`${DEC_28}|New date: Dec 28`]);
    expect(outcome).toEqual({ ok: true, message: null, messages: [] });
  });

  it("leaves Etsy's own note when the app has none", async () => {
    await sendShipBy(document, { receipt: RECEIPT, to: DEC_28, note: null }, fast);

    expect(submitted).toEqual([`${DEC_28}|Etsy's own note.`]);
  });

  it("presses nothing for a date Etsy doesn't offer", async () => {
    const outcome = await sendShipBy(document, { receipt: RECEIPT, to: DEC_28 + 3 * 86_400, note: null }, fast);

    expect(submitted).toEqual([]);
    expect(outcome).toMatchObject({ ok: false, maybeSent: false });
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
  let sent: string[];
  let etsy: AbortController;

  afterEach(() => etsy.abort());

  beforeEach(() => {
    etsy = new AbortController();
    document.body.innerHTML = orderPage;
    sent = [];
    const drawer = document.querySelector("#drawer-messages")!;
    document.body.addEventListener(
      "click",
      (event) => {
        const el = event.target as HTMLElement;
        if (el.textContent === "Message buyer") {
          const compose = document.querySelector<HTMLTemplateElement>("#drawer-compose")!;
          drawer.replaceChildren(compose.content.cloneNode(true));
        } else if (el.textContent === "Send") {
          sent.push(drawer.querySelector("textarea")!.value);
          drawer.replaceChildren();
        }
      },
      { signal: etsy.signal },
    );
  });

  it("goes from this order's drawer, in the seller's words over Etsy's link", async () => {
    const outcome = await sendFromOrder(document, { receipt: RECEIPT, text: TEXT, files: [] }, fast);

    expect(sent).toEqual([TEXT]);
    expect(outcome).toEqual({ ok: true, message: null, messages: [] });
  });

  it("sends nothing for an order the page doesn't show", async () => {
    const outcome = await sendFromOrder(document, { receipt: 4100000009, text: TEXT, files: [] }, fast);

    expect(sent).toEqual([]);
    expect(outcome).toMatchObject({ ok: false, maybeSent: false });
  });

  it("can't confirm a press the reply box outlives", async () => {
    etsy.abort();
    etsy = new AbortController();
    document.body.addEventListener(
      "click",
      (event) => {
        if ((event.target as HTMLElement).textContent !== "Message buyer") return;
        const compose = document.querySelector<HTMLTemplateElement>("#drawer-compose")!;
        document.querySelector("#drawer-messages")!.replaceChildren(compose.content.cloneNode(true));
      },
      { signal: etsy.signal },
    );

    const outcome = await sendFromOrder(document, { receipt: RECEIPT, text: TEXT, files: [] }, fast);

    expect(outcome).toMatchObject({ ok: false, maybeSent: true });
  });

  it("counts a send whose alert came just before the reply box went", async () => {
    etsy.abort();
    etsy = new AbortController();
    const drawer = document.querySelector("#drawer-messages")!;
    document.body.addEventListener(
      "click",
      (event) => {
        const el = event.target as HTMLElement;
        if (el.textContent === "Message buyer") {
          drawer.replaceChildren(document.querySelector<HTMLTemplateElement>("#drawer-compose")!.content.cloneNode(true));
        } else if (el.textContent === "Send") {
          document.body.insertAdjacentHTML("beforeend", '<div role="alert">Your message was sent</div>');
          setTimeout(() => drawer.replaceChildren(), 20);
        }
      },
      { signal: etsy.signal },
    );

    const outcome = await sendFromOrder(document, { receipt: RECEIPT, text: TEXT, files: [] }, fast);

    expect(outcome).toEqual({ ok: true, message: null, messages: [] });
  });
});
