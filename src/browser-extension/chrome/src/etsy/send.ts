// The send run: every message the seller approved in the app (ADR-0080) goes through these
// steps, in this order, whichever Etsy page sends it, so one claim presses Etsy's button at
// most once. No chrome.* here, so it runs in Vitest against the fixtures.
import type { CapturedMessage, OutboxSend } from "../api";
import { OUTBOX_PARAM, press, waitFor, type Timing } from "./page";

export type SendOutcome =
  | { ok: true; message: CapturedMessage | null; messages: CapturedMessage[] }
  | { ok: false; error: string; maybeSent: boolean };

type Failed = Extract<SendOutcome, { ok: false }>;

export const failed = (error: string, maybeSent = false): Failed => ({ ok: false, error, maybeSent });

/** It went, on a page that shows no conversation to read it back from. */
export const SENT_UNREAD: SendOutcome = { ok: true, message: null, messages: [] };

/** The Etsy page a send goes from: the buyer's conversation, the order's *Update ship by date*
 * dialog, or the order drawer's *Message buyer*. */
export type SendFrom = "conversation" | "ship-by" | "drawer";

export const ETSY = "https://www.etsy.com";

/** Which page `send` goes from, and its address on `etsy`: the buyer's conversation, else the
 * order, whose drawer's *Message buyer* starts one; a new ship-by date is moved on the order.
 * Etsy sends the bare orders address on to the order's tab, open or completed, with this hash
 * kept (seen 2026-12-21). */
export function sendPlace(send: Pick<OutboxSend, "receipt" | "kind" | "conversation_id">, etsy: string): { from: SendFrom; url: string } {
  const hash = `#${OUTBOX_PARAM}=${send.receipt}`;
  const order = `${etsy}/your/orders/sold?order_id=${send.receipt}${hash}`;
  if (send.kind === "ship-by-extended") return { from: "ship-by", url: order };
  if (send.conversation_id === null) return { from: "drawer", url: order };
  return { from: "conversation", url: `${etsy}/messages/${send.conversation_id}${hash}` };
}

export type Filled = { ok: true; button: HTMLElement } | { ok: false; error: string };

/** One Etsy page's part in a send: it finds, fills and reads; only the run presses. */
export interface SendPage {
  /** Waits for the page to show the order; why nothing is sent here when it doesn't. */
  find(): Promise<string | null>;
  /** The message, when the page already shows it went; null when it doesn't or can't tell. */
  shown(): SendOutcome | null;
  /** Fills the message in; the button that sends it, or why nothing is sent. */
  fill(): Promise<Filled>;
  /** After the press: Etsy's answer, once the page shows one. */
  answer(): SendOutcome | null;
  /** The error for a press the page never answered: it may still have gone. */
  unconfirmed: string;
}

export interface RunOptions extends Timing {
  /** This claim was pressed on an earlier load of the tab, which then reloaded. */
  pressedBefore: boolean;
  /** Records the press before it happens; false when it couldn't be, and nothing is pressed. */
  recordPress(): Promise<boolean>;
  /** When the app gives the send up (epoch ms): the PC may sleep between two steps, and by
   * then the seller may have dropped the message or sent it another way. */
  until?: number;
  /** How long the page has to answer the press. */
  readBackMs?: number;
  /** After Etsy's alert, how long the page still has to show the message went. */
  settleMs?: number;
}

export const TOO_LATE = "Etsy's page took too long, so nothing was sent.";
export const PRESSED_BEFORE = "The page reloaded after Send was pressed, and doesn't show whether the message went.";
export const NOT_RECORDED = "Chrome couldn't note the send before pressing, so nothing was sent.";

/** Sends on `page`: checks it is the order's, then presses once unless the page shows the
 * message already went or this claim pressed before, and waits for Etsy's answer. */
export async function runSend(doc: Document, page: SendPage, options: RunOptions): Promise<SendOutcome> {
  const ready = await readyToPress(page, options);
  return "button" in ready ? pressOnce(doc, page, ready.button, options) : ready;
}

async function readyToPress(page: SendPage, { pressedBefore, recordPress, until }: RunOptions): Promise<{ button: HTMLElement } | SendOutcome> {
  const notHere = await page.find();
  if (notHere) return failed(notHere);
  const shown = page.shown();
  if (shown) return shown;
  if (pressedBefore) return failed(PRESSED_BEFORE, true);
  const filled = await page.fill();
  if (!filled.ok) return failed(filled.error);
  if (until !== undefined && Date.now() >= until) return failed(TOO_LATE);
  return (await recordPress()) ? { button: filled.button } : failed(NOT_RECORDED);
}

/** Etsy marks its "Loading" spinners as alerts too (seen 2026-12-23 on the orders page): one
 * the press brings is Etsy at work, not a refusal, which would send the message again. */
const LOADING = /^loading\b/i;

const alerts = (doc: Document) =>
  [...doc.querySelectorAll<HTMLElement>('[role="alert"]')]
    .map((alert) => alert.textContent?.trim() ?? "")
    .filter((words) => !LOADING.test(words));

/** Etsy's own words when it refuses a send: an alert banner the press brought. Taking a banner
 * already there before the press as a refusal would retry a message that went. */
function etsyError(doc: Document, before: Set<string>): string | null {
  const said = alerts(doc).find((words) => words && !before.has(words));
  return said ? `Etsy said: ${said}` : null;
}

/** Etsy's alert means it took nothing, unless the page shows a moment later that it went all
 * the same; silence means it may have. */
async function pressOnce(
  doc: Document, page: SendPage, button: HTMLElement, { readBackMs = 20_000, settleMs = 3_000, ...timing }: RunOptions,
): Promise<SendOutcome> {
  const before = new Set(alerts(doc));
  press(button);
  const refused = () => (etsyError(doc, before) ? "refused" : null);
  const first = await waitFor(() => page.answer() ?? refused(), { ...timing, timeoutMs: readBackMs });
  if (first && first !== "refused") return first;
  if (!first) return failed(page.unconfirmed, true);
  const later = await waitFor(() => page.answer(), { ...timing, timeoutMs: settleMs });
  if (later) return later;
  const said = etsyError(doc, before);
  return said ? failed(said) : failed(page.unconfirmed, true);
}
