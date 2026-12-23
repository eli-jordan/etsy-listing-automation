// Etsy's side of the three pages a send goes from, faked over the synthetic fixtures for the
// tests: what each does when its button is pressed. Listeners sit on the document, so they
// outlive a reload, which renders the page afresh.
import conversation from "./fixtures/conversation.html?raw";
import orderPage from "./fixtures/order-ship-by.html?raw";

/** How Etsy answers a press: it went, it refused with an alert banner, nothing shows, a banner
 * then it went all the same, or (in the conversation) it shows marked as not sent. */
export type Answer = "posts" | "refuses" | "ignores" | "refuses-then-posts" | "marks-unsent";

export interface FakeEtsy {
  /** How often the button that sends was pressed. */
  presses: number;
  /** What Etsy took: the words, or for the ship-by dialog `date|note`. */
  sent: string[];
  /** Renders the page afresh, as a reload does. */
  reload(): void;
  stop(): void;
}

/** The fixture's element: a fake whose fixture lacks it is a broken test. */
function the<T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`The fixture has no ${selector}`);
  return el;
}

const refusal = () => document.body.insertAdjacentHTML("beforeend", '<div role="alert">Message could not be sent</div>');
const pressed = (event: Event, name: string) => (event.target as HTMLElement).closest("button")?.textContent === name;
const conversationBox = () => the<HTMLTextAreaElement>('textarea[placeholder="Type your reply"]');

/** Etsy turns an address into a link and shows it without its scheme (seen 2026-12-22). */
const linked = (html: string) => html.replace(/https?:\/\/(\S+)/g, '<a href="$&" target="_blank">$1</a>');

/** A seller message in the conversation, as Etsy renders one, with whatever Etsy shows beside it. */
export function postInThread(words: string, beside = "") {
  const row = document.createElement("div");
  row.className = "wt-display-flex-xs wt-justify-content-flex-end";
  row.innerHTML = `<div class="wt-rounded"><span class="screen-reader-only">Message:</span><div class="wt-text-body-01"></div></div>${beside}<p class="timestamp-color">11:58 AM</p>`;
  const body = the(".wt-text-body-01", row);
  body.textContent = words;
  body.innerHTML = linked(body.innerHTML);
  the(".scrolling-message-list").append(row);
}

function fake(html: string): FakeEtsy & { signal: AbortSignal } {
  const listening = new AbortController();
  document.body.innerHTML = html;
  return {
    presses: 0,
    sent: [],
    reload: () => void (document.body.innerHTML = html),
    stop: () => listening.abort(),
    signal: listening.signal,
  };
}

/** The buyer's conversation: Send posts Etsy's state into the thread as the seller's message. As
 * on the real page (2026-12-23), the state takes the box's text at an input event and a redraw
 * writes it into the box a moment later; `takesInput: false` is a box whose state never hears
 * the extension's input, so the redraw puts back what it held. */
export function fakeConversation(answer: Answer = "posts", { takesInput = true } = {}): FakeEtsy {
  const etsy = fake(conversation);
  let state = "";
  document.addEventListener("input", (event) => {
    const box = event.target as HTMLTextAreaElement;
    if (box.tagName !== "TEXTAREA") return;
    if (takesInput) state = box.value;
    setTimeout(() => {
      if (box.value !== state) box.value = state;
    }, 5);
  }, { signal: etsy.signal });
  document.addEventListener("click", (event) => {
    if (!pressed(event, "Send")) return;
    etsy.presses++;
    const words = state;
    if (answer === "refuses" || answer === "refuses-then-posts") refusal();
    if (answer === "posts") postInThread(words);
    if (answer === "refuses-then-posts") setTimeout(() => postInThread(words), 20);
    if (answer === "marks-unsent") postInThread(words, "<span>Not sent. Try again</span>");
    if (answer === "ignores" || answer === "refuses") return;
    conversationBox().value = "";
    state = "";
    etsy.sent.push(words);
  }, { signal: etsy.signal });
  return etsy;
}

const clone = (id: string) => the<HTMLTemplateElement>(`#${id}`).content.cloneNode(true);

/** How long the drawer's reply box takes to copy its text into Etsy's state: about 155 ms on the
 * real page (2026-12-23), a second or more in a background tab. */
export const DRAWER_STATE_MS = 30;

/** The order's page: its menu opens the *Update ship by date* dialog, whose button closes it;
 * the drawer's *Message buyer* opens a reply box there. As on the real page, the box's text
 * reaches Etsy's state `DRAWER_STATE_MS` after an input, read from the box then; Send posts that
 * state, and is disabled while it is empty. Once it went, the drawer shows it as the order's
 * latest message, in a `pre.note` beside its date link (assumed: the real drawer was seen showing
 * the latest message on a fresh load, not yet straight after a Send); `showsSent: false` is a
 * drawer that just empties. */
export function fakeOrderPage(answer: Answer = "posts", { showsSent = true } = {}): FakeEtsy {
  const etsy = fake(orderPage);
  const { signal } = etsy;
  const drawer = () => the("#drawer-messages");
  let state = "";
  const sendIn = (root: ParentNode) => [...root.querySelectorAll("button")].find((b) => b.textContent === "Send");
  const showState = () => {
    const send = sendIn(drawer());
    if (!send) return;
    send.classList.toggle("is-disabled", !state.trim());
    send.disabled = !state.trim();
  };
  document.addEventListener("input", (event) => {
    const box = event.target as HTMLTextAreaElement;
    if (!drawer().contains(box)) return;
    setTimeout(() => {
      state = box.value;
      showState();
    }, DRAWER_STATE_MS);
  }, { signal });
  const went = (done: () => void) => {
    if (answer === "refuses" || answer === "refuses-then-posts") refusal();
    if (answer === "posts") done();
    if (answer === "refuses-then-posts") setTimeout(done, 20);
  };
  document.addEventListener("click", (event) => {
    const el = event.target as HTMLElement;
    if (el.getAttribute("aria-label") === "Order actions") the("#drawer-menu").replaceChildren(clone("drawer-items"));
    else if (el.getAttribute("role") === "menuitem") the("#wt-modal-container").replaceChildren(clone("dialog"));
    else if (pressed(event, "Message buyer") || pressed(event, "Reply")) {
      drawer().replaceChildren(clone("drawer-compose"));
      state = the<HTMLTextAreaElement>("textarea", drawer()).value;
      showState();
    } else if (pressed(event, "Send") && drawer().contains(el)) {
      if ((el.closest("button") as HTMLButtonElement).disabled) return;
      etsy.presses++;
      const words = state;
      went(() => {
        etsy.sent.push(words);
        drawer().replaceChildren();
        if (!showsSent) return;
        const latest = document.createElement("div");
        latest.innerHTML = '<a href="/conversations/1760606009">Dec 23, 2026</a><div class="text-body-smaller"><pre class="note"></pre></div><button type="button">Reply</button>';
        the("pre.note", latest).textContent = words;
        drawer().append(latest);
      });
    }
  }, { signal });
  document.addEventListener("submit", (event) => {
    event.preventDefault();
    etsy.presses++;
    const form = event.target as HTMLFormElement;
    const moved = `${the<HTMLSelectElement>("select", form).value}|${the<HTMLTextAreaElement>("textarea", form).value}`;
    went(() => {
      etsy.sent.push(moved);
      the("#wt-modal-container").replaceChildren();
    });
  }, { signal });
  return etsy;
}
