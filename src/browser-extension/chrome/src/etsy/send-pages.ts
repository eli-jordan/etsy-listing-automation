// The three Etsy pages an approved message goes from, as the send run's adapters: each finds
// the order, fills the message in and reads Etsy's answer. None of them presses the button that
// sends; etsy/send.ts does, once.
import type { CapturedMessage, OutboxSend } from "../api";
import {
  composeBox, fill as typeInto, insertProof, press, readThread, receiptOnPage, sameMessage, sellerPosts, sendButton, threadLoaded, waitFor,
  type Attach, type Timing,
} from "./page";
import { SEL } from "./selectors";
import { SENT_UNREAD, failed, type SendFrom, type SendPage } from "./send";
import { fillShipBy, orderScope } from "./ship-by";

export interface PageOptions extends Timing {
  now?: () => Date;
  attach?: Attach;
  /** How long the conversation waits for Etsy's redraw after filling the box. */
  redrawMs?: number;
}

/** The page for a send from `from`, with the files it attaches. */
export function sendPage(
  doc: Document, { from, send, files }: { from: SendFrom; send: OutboxSend; files: File[] }, options: PageOptions = {},
): SendPage {
  const { receipt, text } = send;
  if (from === "ship-by") return inShipByDialog(doc, { receipt, to: send.ship_by_to, note: text || null }, options);
  if (from === "drawer") return inOrderDrawer(doc, { receipt, text, files }, options);
  return inConversation(doc, { receipt, text, files, since: new Date(send.since * 1000) }, options);
}

/** Etsy shows a message's time to the minute. */
const MINUTE = 60_000;
const NO_SEND = "Etsy's Send button wasn't found.";
const NO_DATE = "The app sent no ship-by date.";

/** The message an earlier try, or the seller by hand, already sent: these words since `since`,
 * with no sign on it that it didn't go. */
function alreadySent(doc: Document, now: Date, text: string, since: Date | undefined): CapturedMessage | null {
  if (!since) return null;
  const from = since.getTime() - (since.getTime() % MINUTE);
  const posted = sellerPosts(doc, now, text).find(({ message, unsent }) => !unsent && message.at && Date.parse(message.at) >= from);
  return posted?.message ?? null;
}

/**
 * The buyer's conversation, which must be order `receipt`'s: one whose sidebar names another
 * order, or none, gets nothing. The words already there since the approval (`since`) count as
 * sent. After the press it waits for a new seller message with those words.
 */
export function inConversation(
  doc: Document,
  { receipt, text, files, since }: { receipt: number; text: string; files: File[]; since?: Date },
  { now = () => new Date(), attach, redrawMs = 1500, ...timing }: PageOptions = {},
): SendPage {
  let known = new Set<string>();
  const thread = () => readThread(doc, now()) ?? [];
  return {
    unconfirmed: "Send was pressed, but the conversation didn't show the message.",
    async find() {
      const onPage = await waitFor(() => receiptOnPage(doc), { timeoutMs: 10_000, ...timing });
      if (onPage !== receipt) {
        return onPage ? `This conversation is order #${onPage}'s, not #${receipt}'s.` : "The conversation doesn't name its order, so nothing was sent.";
      }
      return (await threadLoaded(doc, { timeoutMs: 10_000, ...timing })) ? null : "Etsy's conversation didn't load.";
    },
    shown() {
      const message = alreadySent(doc, now(), text, since);
      return message && { ok: true, message, messages: thread() };
    },
    async fill() {
      known = new Set(thread().map((m) => m.id));
      const stillHere = () => receiptOnPage(doc) === receipt;
      const inserted = await insertProof(doc, { files, text }, { stillHere, ...(attach && { attach }), ...timing });
      if (!inserted.ok) return inserted;
      const box = composeBox(doc);
      const button = box && sendButton(box);
      if (!button) return { ok: false, error: NO_SEND };
      if (!(await settled(box, text, redrawMs))) {
        typeInto(box, "");
        return { ok: false, error: "Etsy's reply box didn't take the message, so nothing was sent." };
      }
      return { ok: true, button };
    },
    answer() {
      const found = sellerPosts(doc, now(), text).find(({ message }) => !known.has(message.id));
      if (!found) return null;
      return found.unsent ? failed("Etsy marked the message as not sent.") : { ok: true, message: found.message, messages: thread() };
    },
  };
}

/**
 * Order `receipt`'s *Update ship by date* dialog: moves the date to `to` (epoch seconds) with
 * `note` (null leaves Etsy's own), for *Update and message buyer*. It went once the dialog
 * closes.
 */
export function inShipByDialog(
  doc: Document, { receipt, to, note }: { receipt: number; to: number | null; note: string | null }, timing: Timing = {},
): SendPage {
  let dialog: HTMLElement | null = null;
  return {
    unconfirmed: "The dialog's button was pressed, but the dialog stayed open.",
    async find() {
      if (!to) return NO_DATE;
      const order = await waitFor(() => orderScope(doc, receipt), { timeoutMs: 20_000, ...timing });
      return order ? null : `Etsy's page didn't show order #${receipt}, so nothing was sent.`;
    },
    shown: () => null,
    async fill() {
      if (!to) return { ok: false, error: NO_DATE };
      const filled = await fillShipBy(doc, { receipt, to, note }, timing);
      if (!filled.ok) return filled;
      dialog = filled.dialog.dialog;
      return { ok: true, button: filled.dialog.confirm };
    },
    answer: () => (dialog && !dialog.isConnected ? SENT_UNREAD : null),
  };
}

const NO_MESSAGE_BUYER = "The order on Etsy had no Message buyer, so nothing was sent.";

/**
 * The buyer's conversation, when order `receipt` already has one: its drawer then shows the
 * latest message beside a date link to `/conversations/<id>` (seen 2026-12-23, also when the app
 * hadn't read the conversation, as after a ship-by note). A send goes from there rather than the
 * drawer, where Etsy's read-back is the conversation's own.
 */
export async function conversationOfOrder(doc: Document, receipt: number, timing: Timing = {}): Promise<string | null> {
  const scope = await waitFor(() => {
    const order = orderScope(doc, receipt);
    return order && messageBuyer(order) ? order : null;
  }, { timeoutMs: 20_000, ...timing });
  const link = scope?.querySelector(SEL.drawerConversation)?.getAttribute("href");
  return /\/conversations\/(\d+)/.exec(link ?? "")?.[1] ?? null;
}

/**
 * A buyer's first message, from order `receipt`'s drawer: its *Message buyer* opens a reply box
 * there, which Etsy fills with a link to the order and the seller's words replace. The drawer
 * shows no conversation to read back, so it went once the box empties or goes, and the app
 * reads the conversation at its next check.
 */
export function inOrderDrawer(
  doc: Document, { receipt, text, files }: { receipt: number; text: string; files: File[] }, { attach, ...timing }: PageOptions = {},
): SendPage {
  let scope: HTMLElement | null = null;
  let shownBefore = 0;
  const shown = () => (scope ? [...scope.querySelectorAll<HTMLElement>(SEL.drawerMessage)].filter((note) => sameMessage(note.innerText ?? note.textContent ?? "", text)).length : 0);
  return {
    unconfirmed: "Send was pressed, but the order on Etsy didn't show the message.",
    async find() {
      // Etsy shows the order's row before its drawer, and the drawer before its button (about
      // 0.2 s each on 2026-12-23), so wait for the button, not the first scope.
      scope = await waitFor(() => {
        const order = orderScope(doc, receipt);
        return order && messageBuyer(order) ? order : null;
      }, { timeoutMs: 20_000, ...timing });
      if (scope) return null;
      return orderScope(doc, receipt) ? NO_MESSAGE_BUYER : `Etsy's page didn't show order #${receipt}, so nothing was sent.`;
    },
    shown: () => null,
    async fill() {
      const order = scope;
      const start = order && messageBuyer(order);
      if (!order || !start) return { ok: false, error: NO_MESSAGE_BUYER };
      shownBefore = shown();
      press(start);
      const box = await waitFor(() => composeBox(order), { timeoutMs: 10_000, ...timing });
      if (!box) return { ok: false, error: "Message buyer didn't open a reply box, so nothing was sent." };
      const button = sendButton(box);
      if (!button) return { ok: false, error: NO_SEND };
      // The box copies its text into Etsy's state a moment after an input (155 ms on 2026-12-23,
      // a second or more in a background tab), and Send posts that state, not the box: pressed
      // sooner, it sent Etsy's own link. Send is disabled while the state is empty, so wait for
      // it to go off once the link is cleared, and on again with the message in.
      typeInto(box, "");
      if (!(await waitFor(() => disabled(button), { timeoutMs: 10_000, ...timing }))) {
        return { ok: false, error: "Etsy's reply box kept its link, so nothing was sent." };
      }
      const inserted = await insertProof(order, { files, text }, { ...(attach && { attach }), ...timing });
      if (!inserted.ok) return inserted;
      if (!(await waitFor(() => !disabled(button) && box.value === text, { timeoutMs: 10_000, ...timing }))) {
        return { ok: false, error: "Etsy's reply box didn't take the message, so nothing was sent." };
      }
      return { ok: true, button };
    },
    // It went once the drawer shows these words as the order's latest message one more time than
    // before; an empty box alone once hid that Etsy had sent its own link instead.
    answer: () => (shown() > shownBefore ? SENT_UNREAD : null),
  };
}

/**
 * The conversation's reply box takes the input into Etsy's state at the event, and Etsy redraws
 * about 10 ms later (2026-12-23); a background tab runs that timer a second or more late. A timer
 * set after the input fires after Etsy's own, so this wait lets the redraw come first; then the
 * box must still hold `text`. The conversation's read-back catches anything else that went.
 */
async function settled(box: HTMLTextAreaElement, text: string, redrawMs: number): Promise<boolean> {
  await new Promise((resolve) => setTimeout(resolve, redrawMs));
  return box.value === text;
}

const disabled = (button: HTMLElement) =>
  (button as HTMLButtonElement).disabled || button.classList.contains("is-disabled");

/** The order's own *Message buyer*, in its scope. */
function messageBuyer(scope: HTMLElement): HTMLElement | null {
  const named = (el: HTMLElement) =>
    [el.textContent, el.getAttribute("aria-label")].some((name) => SEL.messageBuyer.test(name?.trim() ?? ""));
  return [...scope.querySelectorAll<HTMLElement>("a, button")].find(named) ?? null;
}
