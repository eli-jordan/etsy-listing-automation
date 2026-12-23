import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import conversation from "./fixtures/conversation.html?raw";
import inbox from "./fixtures/inbox.html?raw";
import newPhoto from "./fixtures/conversation-new-photo.html?raw";
import sentProof from "./fixtures/sent-proof.html?raw";
import {
  inboxLoaded,
  insertProof,
  listInbox,
  markUnread,
  messageCount,
  nextInboxPage,
  placeFloating,
  placeInReplyBox,
  readOrderHistory,
  readThread,
  receiptOnPage,
  route,
  threadLoaded,
  undoInsert,
  watchThread,
} from "./page";

const NOW = new Date(2026, 11, 3, 12, 0); // Thu, Dec 3 2026, local time
const fast = { timeoutMs: 500, stepMs: 5, pauseMs: 0 };

function load(html: string) {
  document.body.innerHTML = html;
}

describe("route", () => {
  it("takes a follow-up hand-off on the buyer's conversation", () => {
    const url = new URL("https://www.etsy.com/messages/1489203317#studio-assist=review-request&order_id=42");
    expect(route(url)).toEqual({
      page: "conversation",
      conversationId: "1489203317",
      mode: "assist",
      handoff: { receipt: 42, kind: "review-request" },
    });
  });

  it("reads the conversation, the inbox and the order page the app hands off to", () => {
    expect(route(new URL("https://www.etsy.com/messages/1489203317"))).toEqual({
      page: "conversation",
      conversationId: "1489203317",
      mode: "assist",
    });
    expect(route(new URL("https://www.etsy.com/messages#studio-assist-refresh"))).toEqual({
      page: "inbox",
      mode: "refresh",
    });
    expect(route(new URL("https://www.etsy.com/messages/all?page=2#studio-assist-restore"))).toEqual({
      page: "inbox",
      mode: "restore",
    });
    expect(
      route(
        new URL("https://www.etsy.com/your/orders/sold?order_id=4271093384#studio-assist=proof"),
      ),
    ).toEqual({ page: "order", receipt: 4271093384, handoff: "proof", mode: "assist" });
    expect(route(new URL("https://www.etsy.com/your/orders/sold"))).toEqual({
      page: "other",
      mode: "assist",
    });
  });

  it.each(["extra-revised-proof", "extra-revision-price", "shipped", "delivered", "review-request"])(
    "takes the %s hand-off",
    (kind) => {
    const r = route(
      new URL(`https://www.etsy.com/your/orders/sold?order_id=42#studio-assist=${kind}`),
    );
    expect(r).toEqual({ page: "order", receipt: 42, handoff: kind, mode: "assist" });
    },
  );

  it("takes a new ship-by date, and keeps it through Etsy's redirect", () => {
    for (const path of ["sold?order_id=42", "sold/new?order_id=42&search_query=42"]) {
      const r = route(new URL(`https://www.etsy.com/your/orders/${path}#studio-assist-ship-by=1798498740`));
      expect(r).toEqual({ page: "order", receipt: 42, shipBy: 1798498740, mode: "assist" });
    }
  });

  it("ignores a hand-off kind the app doesn't send", () => {
    const r = route(new URL("https://www.etsy.com/your/orders/sold?order_id=42#studio-assist=x"));
    expect(r).toEqual({ page: "order", receipt: 42, mode: "assist" });
  });
});

describe("inbox", () => {
  beforeEach(() => load(inbox));

  it("lists each conversation and whether it is unread", () => {
    expect(listInbox(document)).toEqual([
      { conversationId: "1489203317", unread: false },
      { conversationId: "1490110022", unread: true },
      { conversationId: "1471200045", unread: false },
    ]);
  });

  it("follows the inbox's next page on Etsy", () => {
    const url = new URL("https://www.etsy.com/messages/all#studio-assist-refresh");
    document.querySelector("main")!.insertAdjacentHTML("beforeend", '<a rel="next" href="?page=2">Next</a>');
    expect(nextInboxPage(document, url)).toBe("https://www.etsy.com/messages/all?page=2");
    document.querySelector("a[rel=next]")!.setAttribute("href", "https://example.com/messages?page=2");
    expect(nextInboxPage(document, url)).toBeNull();
  });

  it("never ticks another row's checkbox for a card without one", async () => {
    document.querySelector("li:nth-child(2) input")!.remove();
    const result = await markUnread(document, ["1490110022"], { ...fast, timeoutMs: 20 });
    expect(result.results).toEqual({ "1490110022": "not listed" });
    expect([...document.querySelectorAll<HTMLInputElement>("input")].some((b) => b.checked)).toBe(false);
  });

  it("finds Mark Unread by its text, aria-label or title, whatever its case", async () => {
    const toolbar = [...document.querySelectorAll("button")].find((b) => b.textContent === "Mark Unread")!;
    toolbar.textContent = "Mark unread";
    let pressed = 0;
    toolbar.addEventListener("click", () => pressed++);
    await markUnread(document, ["1489203317"], { ...fast, timeoutMs: 20 });
    toolbar.remove();
    document.body.insertAdjacentHTML("beforeend", '<button type="button" aria-label="Mark as unread">✉</button>');
    document.querySelector("button[aria-label]")!.addEventListener("click", () => pressed++);
    await markUnread(document, ["1489203317"], { ...fast, timeoutMs: 20 });
    expect(pressed).toBe(2);
  });

  it("marks conversations unread with the bulk action, as a real click does", async () => {
    const button = [...document.querySelectorAll("button")].find(
      (b) => b.textContent === "Mark Unread",
    )!;
    const seen: string[] = [];
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
      button.addEventListener(type, () => seen.push(type));
    }
    button.addEventListener("click", () => {
      for (const box of document.querySelectorAll<HTMLInputElement>("input[type=checkbox]")) {
        if (box.checked) {
          box.parentElement!.querySelector(".screen-reader-only")!.textContent = "unread message";
        }
      }
    });
    // A row whose checkbox lacks spike 6's data-clg-id still gets ticked.
    document.querySelector("li:nth-child(3) input")!.removeAttribute("data-clg-id");

    const result = await markUnread(document, ["1489203317", "1471200045", "999"], fast);

    expect(seen).toEqual(["pointerdown", "mousedown", "pointerup", "mouseup", "click"]);
    expect(result).toEqual({
      ok: true,
      results: { "1489203317": "unread", "1471200045": "unread", "999": "not listed" },
    });
    expect(listInbox(document)[0]).toEqual({ conversationId: "1489203317", unread: true });
  });
});

describe("conversation", () => {
  it("joins the page to its order through the sidebar's #<receipt> link", () => {
    load(conversation);
    expect(receiptOnPage(document)).toBe(4271093384);
    load("<main></main>");
    expect(receiptOnPage(document)).toBeNull();
  });

  it("joins a guest's conversation, which has no sidebar, to its order through the page's data", () => {
    // A guest buyer's conversation shows no buyer sidebar; Etsy's page data names the
    // conversation and its order (seen 2026-12-23).
    const guest = (conversationId: number) =>
      `<script type="text/javascript">Etsy.init({"conversation_id":${conversationId},"is_shop_employee":false,"context":{"receipt":{"receipt_id":4287193505,"transactions":[]}}})</script><main></main>`;
    const at = (path: string) => history.replaceState(null, "", path);

    at("/messages/1760606009");
    load(guest(1760606009));
    expect(receiptOnPage(document)).toBe(4287193505);

    // Data a different conversation loaded with: Etsy moved on without a reload.
    at("/messages/1760606010");
    expect(receiptOnPage(document)).toBeNull();
    at("/");
  });

  it("reads buyer messages with Etsy's ids and seller messages with stable ids of their own", () => {
    load(conversation);
    const messages = readThread(document, NOW)!;

    expect(messages.map((m) => [m.sender, m.text.slice(0, 24)])).toEqual([
      ["buyer", "Hi! Would the western po"],
      ["seller", "Hi Hannah! Big ears look"],
      ["buyer", "Just ordered the western"],
    ]);
    expect(messages[0]!.id).toBe("5551000001");
    expect(messages[2]!.id).toBe("5551000002");
    expect(messages[1]!.id).toMatch(/^seller-[0-9a-z]+$/);
    expect(new Date(messages[0]!.at!)).toEqual(new Date(2026, 11, 1, 9, 48));
    expect(new Date(messages[2]!.at!)).toEqual(new Date(2026, 11, 1, 14, 14));
    expect(readThread(document, NOW)).toEqual(messages);
    expect(messageCount(document)).toBe(3);
  });

  it("reads the photos a buyer attached, at full size when Etsy links it", () => {
    load(conversation);
    const [question, , ordered] = readThread(document, NOW)!;
    expect(question!.attachments).toBeUndefined();
    expect(ordered!.attachments).toEqual(["https://i.etsystatic.com/biscuit.jpg"]);

    load(newPhoto);
    const [request, photo] = readThread(document, NOW)!;
    expect(request!.attachments).toBeUndefined();
    expect(photo).toMatchObject({
      id: "5551000003",
      sender: "buyer",
      text: "",
      attachments: ["https://i.etsystatic.com/biscuit-daylight_fullxfull.jpg"],
    });
  });

  it("reads a photo the buyer simulator marks as an attachment", () => {
    load(`<main><div class="scrolling-message-list">
      <div><span class="screen-reader-only">Date:</span><span>Today</span></div>
      <div>
        <img class="convo-user-avatar-large" src="data:image/svg+xml,a" alt="" />
        <div id="emoji-reaction-bubble-7">
          <img data-studio-assist-attachment src="http://localhost:8100/simulator/uploads/00001.jpg" alt="" />
        </div>
        <p class="timestamp-color">9:00 AM</p>
      </div>
    </div></main>`);
    expect(readThread(document, NOW)).toEqual([
      expect.objectContaining({
        id: "7",
        sender: "buyer",
        attachments: ["http://localhost:8100/simulator/uploads/00001.jpg"],
      }),
    ]);
  });

  it("reads a sent proof, dating it from Etsy's Today header", () => {
    load(sentProof);
    const proof = readThread(document, NOW)!.at(-1)!;

    expect(proof).toMatchObject({
      sender: "seller",
      text: "Hi Hannah, here is the proof for Biscuit's Western Pet Portrait Tee.",
    });
    expect(new Date(proof.at!)).toEqual(new Date(2026, 11, 3, 11, 5));
    expect(proof.id).toMatch(/^seller-/);
  });

  it("dates a header from last year when this year's date is still to come", () => {
    load(conversation.replace("Tue, Dec 1", "Wed, Dec 31"));
    const january = new Date(2027, 0, 2, 12, 0);
    expect(new Date(readThread(document, january)![0]!.at!)).toEqual(new Date(2026, 11, 31, 9, 48));
  });

  it("puts the chip after Etsy's icon buttons and the tray above the reply box, clear of Send", () => {
    load(conversation);
    const tray = document.createElement("div");
    const chip = document.createElement("div");
    const divider = document.querySelector(".create-custom-order-divider")!;

    expect(placeInReplyBox(document, tray, chip)).toBe(true);
    expect(chip.parentElement).toBe(divider.parentElement); // Etsy's left group, with the icons
    expect(chip.nextElementSibling).toBe(divider);
    expect(chip.previousElementSibling?.querySelector("button")).not.toBeNull();
    expect(tray.nextElementSibling).toBe(document.querySelector(".compose"));
    expect(document.querySelector(".compose")!.contains(tray)).toBe(false);
    const send = [...document.querySelectorAll("button")].find((b) => b.textContent === "Send")!;
    expect(send.parentElement!.contains(chip)).toBe(false);

    tray.remove();
    chip.remove();
    expect(placeInReplyBox(document, tray, chip)).toBe(true); // Etsy re-rendered the box
    expect(tray.isConnected && chip.isConnected).toBe(true);
  });

  it.each([
    ["no Create custom order", "<div class='compose'><textarea placeholder='Type your reply'></textarea><div><div><button>Upload</button></div><div><button>Send</button></div></div></div>"],
    ["no Send", "<div class='compose'><textarea placeholder='Type your reply'></textarea><div><button>Upload</button><button>Create custom order</button></div></div>"],
    ["no icon buttons ahead of Create custom order", "<div class='compose'><textarea placeholder='Type your reply'></textarea><div><div><span></span><div><button>Create custom order</button></div></div><div><button>Send</button></div></div></div>"],
  ])("finds no reply box it knows with %s, and leaves the page alone", (_, html) => {
    load(html);
    const before = document.body.innerHTML;
    expect(placeInReplyBox(document, document.createElement("div"), document.createElement("div"))).toBe(false);
    expect(document.body.innerHTML).toBe(before);
  });

  it("floats the panel when the reply box isn't one it knows", () => {
    load("<main><div class='scrolling-message-list'></div></main>");
    const host = document.createElement("div");
    placeFloating(document, host);
    expect(host.parentElement).toBe(document.documentElement);
  });

  it("finds no thread on a page without Etsy's message list", () => {
    load("<main><p>Loading</p></main>");
    expect(readThread(document, NOW)).toBeNull();
  });
});

describe("insert proof", () => {
  const files = [
    new File(["design"], "proof-4271093384.png", { type: "image/png" }),
    new File(["mockup"], "mockup-4271093384.jpg", { type: "image/jpeg" }),
  ];

  /** Etsy's side of an attach: it uploads the file and shows a "Remove <name>" chip. */
  function etsyAttach(input: HTMLInputElement, file: File) {
    const li = document.createElement("li");
    li.innerHTML = `<button type="button" aria-label="Remove ${file.name}">x</button>`;
    li.querySelector("button")!.addEventListener("click", () => li.remove());
    input.closest(".compose")!.querySelector("ul")!.append(li);
  }

  beforeEach(() => load(conversation));

  it("attaches both images one at a time and fills the reply box as typing would", async () => {
    const box = document.querySelector("textarea")!;
    const typed: string[] = [];
    box.addEventListener("input", () => typed.push(box.value));
    const attached: string[] = [];
    const attach = (input: HTMLInputElement, file: File) => {
      attached.push(file.name);
      etsyAttach(input, file);
    };

    const result = await insertProof(document, { files, text: "Hi Hannah" }, { ...fast, attach });

    expect(result).toEqual({ ok: true });
    expect(attached).toEqual(["proof-4271093384.png", "mockup-4271093384.jpg"]);
    expect(typed).toEqual(["Hi Hannah"]);
    expect(document.querySelector("button")?.textContent).not.toBe("Send");
  });

  it("refuses when the reply box already has text or an attachment", async () => {
    document.querySelector("textarea")!.value = "draft";
    expect(await insertProof(document, { files, text: "x" }, { ...fast, attach: etsyAttach })).toEqual({
      ok: false,
      error: "The reply box already has text. Clear it first.",
    });

    load(conversation);
    etsyAttach(document.querySelector("input[type=file]")!, files[0]!);
    expect(await insertProof(document, { files, text: "x" }, { ...fast, attach: etsyAttach })).toEqual({
      ok: false,
      error: "An attachment is already waiting. Remove it first.",
    });
  });

  it("reports Etsy's upload error instead of filling the text", async () => {
    const attach = () => {
      document.body.insertAdjacentHTML("beforeend", "<p>Hmm. Something went wrong. Please try again.</p>");
    };
    const result = await insertProof(document, { files, text: "x" }, { ...fast, attach });
    expect(result).toEqual({ ok: false, error: "Etsy refused proof-4271093384.png." });
    expect(document.querySelector("textarea")!.value).toBe("");
  });

  it("stops when the seller opens another conversation during the insert", async () => {
    let here = true;
    const attach = (input: HTMLInputElement, file: File) => {
      etsyAttach(input, file);
      here = false; // the seller clicked another buyer while the first upload ran
    };

    const result = await insertProof(document, { files, text: "Hi" }, { ...fast, attach, stillHere: () => here });

    expect(result).toEqual({ ok: false, error: expect.stringContaining("conversation changed") });
    expect(document.querySelectorAll('button[aria-label^="Remove "]')).toHaveLength(1);
    expect(document.querySelector("textarea")!.value).toBe("");
  });

  it("undoes an insert: removes the attachments and clears the text", async () => {
    await insertProof(document, { files, text: "Hi" }, { ...fast, attach: etsyAttach });

    undoInsert(document, files.map((f) => f.name));

    expect(document.querySelectorAll('button[aria-label^="Remove "]')).toHaveLength(0);
    expect(document.querySelector("textarea")!.value).toBe("");
  });
});

describe("waiting on Etsy's page", () => {
  afterEach(() => vi.useRealTimers());

  it("finds the thread and the inbox once Etsy renders them, and gives up after a while", async () => {
    load("");
    const brief = { ...fast, timeoutMs: 20 };
    expect(await threadLoaded(document, brief)).toBeNull();
    expect(await inboxLoaded(document, brief)).toBeNull();

    load(conversation);
    expect(await threadLoaded(document, fast)).not.toBeNull();
    load(inbox);
    expect(await inboxLoaded(document, fast)).not.toBeNull();
  });

  it("calls back when the thread shows a new message, until it stops watching", () => {
    vi.useFakeTimers();
    load(conversation);
    const onNew = vi.fn();
    const stop = watchThread(document, onNew, { stepMs: 2000 });
    const list = document.querySelector(".scrolling-message-list")!;
    const addRow = () => list.append(list.lastElementChild!.cloneNode(true));

    vi.advanceTimersByTime(2000);
    expect(onNew).not.toHaveBeenCalled();
    addRow();
    vi.advanceTimersByTime(2000);
    expect(onNew).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(2000);
    expect(onNew).toHaveBeenCalledOnce();

    stop();
    addRow();
    vi.advanceTimersByTime(4000);
    expect(onNew).toHaveBeenCalledOnce();
  });

  it("loads conversation history back through the latest order's date", async () => {
    load(conversation);
    const list = document.querySelector<HTMLElement>(".scrolling-message-list")!;
    list.style.overflowY = "auto";
    const initial = readThread(document, NOW)!;
    const prepend = vi.fn(() => {
      list.lastElementChild!.remove();
      list.insertAdjacentHTML("afterbegin", `
        <div><span class="screen-reader-only">Date:</span><span>Nov 30</span></div>
        <div><span class="screen-reader-only">Message:</span><p>Earlier</p>
          <p class="timestamp-color">11:01 AM</p></div>
      `);
    });
    Object.defineProperties(list, {
      scrollHeight: { value: 600 },
      clientHeight: { value: 300 },
      scrollTop: { set: prepend },
    });

    const history = await readOrderHistory(document, NOW, fast);

    expect(prepend).toHaveBeenCalledOnce();
    expect(history.historyPending).toBe(false);
    expect(history.messages[0]?.text).toBe("Earlier");
    expect(history.messages.slice(1)).toEqual(initial);
  });

  it("keeps one copy of a seller row after its date loads", async () => {
    load(`
      <div class="buyer-info"><a href="/your/orders/4271093384">Ordered Dec 1 #4271093384</a></div>
      <div class="scrolling-message-list" style="overflow-y:auto">
        <div><span class="screen-reader-only">Message:</span><p>Seller message</p>
          <p class="timestamp-color">11:01 AM</p></div>
      </div>
    `);
    const list = document.querySelector<HTMLElement>(".scrolling-message-list")!;
    Object.defineProperties(list, {
      scrollHeight: { value: 600 },
      clientHeight: { value: 300 },
      scrollTop: { set: () => list.insertAdjacentHTML("afterbegin",
        '<div><span class="screen-reader-only">Date:</span><span>Nov 30</span></div>') },
    });

    const history = await readOrderHistory(document, NOW, fast);

    expect(history.historyPending).toBe(false);
    expect(history.messages).toEqual([expect.objectContaining({ text: "Seller message", at: expect.any(String) })]);
  });

  it("treats a stalled history scroll as incomplete", async () => {
    load(conversation);
    const list = document.querySelector<HTMLElement>(".scrolling-message-list")!;
    list.style.overflowY = "auto";
    Object.defineProperties(list, {
      scrollHeight: { value: 600 },
      clientHeight: { value: 300 },
    });
    const history = await readOrderHistory(document, NOW, { ...fast, pauseMs: 10 });
    expect(history.historyPending).toBe(true);
    expect(history.messages).toHaveLength(3);
  });
});
