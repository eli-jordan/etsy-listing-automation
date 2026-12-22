// Sending a message the seller approved in the app (ADR-0079): the one place the extension
// presses Etsy's Send or the ship-by dialog's button. No chrome.* here, so it runs in Vitest
// against the fixtures. A send counts only once the conversation shows it.
import type { CapturedMessage } from "../api";
import {
  composeBox, fill, insertProof, press, readThread, receiptOnPage, sellerPosts, sendButton, threadLoaded, waitFor,
  type Attach, type Timing,
} from "./page";
import { SEL } from "./selectors";
import { fillShipBy, orderScope } from "./ship-by";

export type SendOutcome =
  | { ok: true; message: CapturedMessage | null; messages: CapturedMessage[] }
  | { ok: false; error: string; maybeSent: boolean };

export const failed = (error: string, maybeSent = false): Extract<SendOutcome, { ok: false }> => ({ ok: false, error, maybeSent });

const alerts = (doc: Document) =>
  [...doc.querySelectorAll<HTMLElement>('[role="alert"]')].map((alert) => alert.textContent?.trim() ?? "");

/** What the page's alerts said before the press: only words Etsy shows after it are its answer.
 * Taking a banner already there as a refusal would retry a message that went. */
const alertsBefore = (doc: Document) => new Set(alerts(doc));

/** Etsy's own words when it refuses a send, from an alert banner the press brought. */
function etsyError(doc: Document, before: Set<string>): string | null {
  const said = alerts(doc).find((words) => words && !before.has(words));
  return said ? `Etsy said: ${said}` : null;
}

/** It went, on a page that shows no conversation to read it back from. */
const SENT_UNREAD: SendOutcome = { ok: true, message: null, messages: [] };

export interface SendOptions extends Timing {
  now?: () => Date;
  attach?: Attach;
  /** How long the conversation has to show the message after the press. */
  readBackMs?: number;
  /** After Etsy's alert, how long the conversation still has to show the message. */
  settleMs?: number;
  /** When the app gives the send up (epoch ms): the PC may sleep between two steps, and by
   * then the seller may have dropped the message or sent it another way. */
  until?: number;
}

export const TOO_LATE = "Etsy's page took too long, so nothing was sent.";

interface PressOptions {
  until: number | undefined;
  readBackMs: number;
  settleMs: number | undefined;
  timing: Timing;
}

/**
 * Presses `button`, then waits for `done` to show that Etsy took it. Etsy's alert means it took
 * nothing, unless `done` shows a moment later all the same; silence means it may have.
 */
async function pressFor<T>(
  doc: Document,
  button: HTMLElement,
  done: () => T | null,
  unconfirmed: string,
  { until, readBackMs, settleMs = 3_000, timing }: PressOptions,
): Promise<{ ok: true; shown: T } | Extract<SendOutcome, { ok: false }>> {
  if (until !== undefined && Date.now() >= until) return failed(TOO_LATE);
  const before = alertsBefore(doc);
  press(button);
  const taken = () => {
    const shown = done();
    return shown === null ? null : { shown };
  };
  const first = await waitFor(() => taken() ?? (etsyError(doc, before) ? "refused" : null), { timeoutMs: readBackMs, ...timing });
  if (first && first !== "refused") return { ok: true, shown: first.shown };
  if (!first) return failed(unconfirmed, true);
  const later = await waitFor(taken, { ...timing, timeoutMs: settleMs });
  if (later) return { ok: true, shown: later.shown };
  const said = etsyError(doc, before);
  return said ? failed(said) : failed(unconfirmed, true);
}

/** Etsy shows a message's time to the minute. */
const MINUTE = 60_000;

/** The message an earlier try, or the seller by hand, already sent: these words since `since`,
 * with no sign on it that it didn't go. */
function alreadySent(doc: Document, now: Date, text: string, since: Date | undefined): CapturedMessage | null {
  if (!since) return null;
  const from = since.getTime() - (since.getTime() % MINUTE);
  const posted = sellerPosts(doc, now, text).find(({ message, unsent }) => !unsent && message.at && Date.parse(message.at) >= from);
  return posted?.message ?? null;
}

/**
 * Sends `text` with `files` in the open conversation, which must be order `receipt`'s: a
 * conversation whose sidebar names another order, or none, gets nothing. The words already
 * there since the approval (`since`) count as sent with no press. Then waits for the
 * conversation to show a new seller message with those words; one that never shows may still
 * have gone, so the seller checks before trying again.
 */
export async function sendInConversation(
  doc: Document,
  { receipt, text, files, since }: { receipt: number; text: string; files: File[]; since?: Date },
  { now = () => new Date(), attach, readBackMs = 20_000, settleMs, until, ...timing }: SendOptions = {},
): Promise<SendOutcome> {
  const onPage = await waitFor(() => receiptOnPage(doc), { timeoutMs: 10_000, ...timing });
  if (onPage !== receipt) {
    return failed(onPage ? `This conversation is order #${onPage}'s, not #${receipt}'s.` : "The conversation doesn't name its order, so nothing was sent.");
  }
  if (!(await threadLoaded(doc, { timeoutMs: 10_000, ...timing }))) return failed("Etsy's conversation didn't load.");
  const already = alreadySent(doc, now(), text, since);
  if (already) return { ok: true, message: already, messages: readThread(doc, now()) ?? [] };
  const known = new Set((readThread(doc, now()) ?? []).map((m) => m.id));
  const stillHere = () => receiptOnPage(doc) === receipt;
  const inserted = await insertProof(doc, { files, text }, { stillHere, ...(attach && { attach }), ...timing });
  if (!inserted.ok) return failed(inserted.error);
  const box = composeBox(doc);
  const send = box && sendButton(box);
  if (!send) return failed("Etsy's Send button wasn't found.");
  const posted = () => {
    const found = sellerPosts(doc, now(), text).find(({ message }) => !known.has(message.id));
    if (!found) return null;
    return found.unsent ? ("marked" as const) : { message: found.message, messages: readThread(doc, now()) ?? [] };
  };
  const sent = await pressFor(doc, send, posted, "Send was pressed, but the conversation didn't show the message.", { until, readBackMs, settleMs, timing });
  if (!sent.ok) return sent;
  return sent.shown === "marked" ? failed("Etsy marked the message as not sent.") : { ok: true, ...sent.shown };
}

/**
 * Moves order `receipt`'s ship-by date to `to` (epoch seconds) with `note` (null leaves
 * Etsy's own), and presses *Update and message buyer*. It counts once the dialog closes.
 */
export async function sendShipBy(
  doc: Document,
  { receipt, to, note }: { receipt: number; to: number; note: string | null },
  { readBackMs = 15_000, settleMs, until, ...timing }: SendOptions = {},
): Promise<SendOutcome> {
  const filled = await fillShipBy(doc, { receipt, to, note }, timing);
  if (!filled.ok) return failed(filled.error);
  const { dialog, confirm } = filled.dialog;
  const closed = () => !dialog.isConnected || null;
  const moved = await pressFor(doc, confirm, closed, "The dialog's button was pressed, but the dialog stayed open.", { until, readBackMs, settleMs, timing });
  return moved.ok ? SENT_UNREAD : moved;
}

/**
 * Sends `text` with `files` as a buyer's first message, from order `receipt`'s drawer: its
 * *Message buyer* opens a reply box there, which Etsy fills with a link to the order and the
 * seller's words replace. The drawer shows no conversation to read back, so the send counts
 * once the box goes, and the app reads the conversation at its next check.
 */
export async function sendFromOrder(
  doc: Document,
  { receipt, text, files }: { receipt: number; text: string; files: File[] },
  { attach, readBackMs = 20_000, settleMs, until, ...timing }: SendOptions = {},
): Promise<SendOutcome> {
  const scope = await waitFor(() => orderScope(doc, receipt), { timeoutMs: 20_000, ...timing });
  const start = scope && messageBuyer(scope);
  if (!scope || !start) return failed("The order on Etsy had no Message buyer, so nothing was sent.");
  press(start);
  const box = await waitFor(() => composeBox(scope), { timeoutMs: 10_000, ...timing });
  if (!box) return failed("Message buyer didn't open a reply box, so nothing was sent.");
  fill(box, "");
  const inserted = await insertProof(scope, { files, text }, { ...(attach && { attach }), ...timing });
  if (!inserted.ok) return failed(inserted.error);
  const send = sendButton(box);
  if (!send) return failed("Etsy's Send button wasn't found.");
  const gone = () => !box.isConnected || !box.value.trim() || null;
  const sent = await pressFor(doc, send, gone, "Send was pressed, but Etsy's reply box stayed open.", { until, readBackMs, settleMs, timing });
  return sent.ok ? SENT_UNREAD : sent;
}

/** The order's own *Message buyer*, in its scope. */
function messageBuyer(scope: HTMLElement): HTMLElement | null {
  const named = (el: HTMLElement) =>
    [el.textContent, el.getAttribute("aria-label")].some((name) => SEL.messageBuyer.test(name?.trim() ?? ""));
  return [...scope.querySelectorAll<HTMLElement>("a, button")].find(named) ?? null;
}
