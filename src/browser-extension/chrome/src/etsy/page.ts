// Reading and writing Etsy's Messages pages. No chrome.* here, so it runs in Vitest against
// the fixtures and can be pasted into DevTools. Only etsy/send.ts presses Etsy's Send, for a
// message the seller approved in the app.
import { MESSAGE_KINDS, type CapturedMessage, type MessageKind } from "../api";
import { LABEL, SEL, chipFor } from "./selectors";

export type Mode = "assist" | "refresh" | "restore";
type ConversationHandoff = { receipt: number; kind: MessageKind };
export type Route =
  | { page: "conversation"; conversationId: string; mode: Mode; handoff?: ConversationHandoff }
  | { page: "inbox"; mode: Mode }
  | { page: "order"; receipt: number; handoff?: MessageKind; shipBy?: number; mode: Mode }
  | { page: "other"; mode: Mode };

/** The hashes the service worker's hourly tab carries, so the content script knows its job. */
export const REFRESH_HASH = "#studio-assist-refresh";
export const RESTORE_HASH = "#studio-assist-restore";

/** The background tab that sends a message the seller approved in the app, and
 * the order it sends for. */
export const OUTBOX_PARAM = "studio-assist-outbox";

/** The order the tab sends an approved message for: from the address, then remembered for
 * the tab, since *Message buyer* moves it to a conversation without the hash. */
export function outboxReceipt(url: URL, session: Pick<Storage, "getItem" | "setItem">): number | null {
  const named = Number(new URLSearchParams(url.hash.slice(1)).get(OUTBOX_PARAM));
  if (named > 0) session.setItem(OUTBOX_PARAM, String(named));
  const kept = Number(session.getItem(OUTBOX_PARAM));
  return kept > 0 ? kept : null;
}

/** The app's hand-off of a new ship-by date, in the epoch seconds Etsy's dialog uses. */
const SHIP_BY_PARAM = "studio-assist-ship-by";

function handoffKind(params: URLSearchParams): MessageKind | undefined {
  const kind = params.get("studio-assist") as MessageKind | null;
  return kind && MESSAGE_KINDS.includes(kind) ? kind : undefined;
}

function conversationHandoff(params: URLSearchParams): ConversationHandoff | undefined {
  const kind = handoffKind(params);
  const receipt = Number(params.get("order_id"));
  return kind && receipt > 0 ? { receipt, kind } : undefined;
}

export function route(url: URL): Route {
  const hash = url.hash;
  const params = new URLSearchParams(hash.slice(1));
  let mode: Mode = "assist";
  if (hash.startsWith(REFRESH_HASH)) mode = "refresh";
  else if (hash.startsWith(RESTORE_HASH)) mode = "restore";
  const conversation = /^\/messages\/(\d+)\/?$/.exec(url.pathname);
  if (conversation?.[1]) {
    const handoff = conversationHandoff(params);
    return { page: "conversation", conversationId: conversation[1], mode, ...(handoff && { handoff }) };
  }
  if (/^\/messages(?:\/all)?\/?$/.test(url.pathname)) return { page: "inbox", mode };
  const receipt = Number(url.searchParams.get("order_id"));
  if (url.pathname.startsWith("/your/orders/sold") && receipt > 0) {
    const kind = handoffKind(params);
    const handoff = kind ? { handoff: kind } : {};
    const to = Number(params.get(SHIP_BY_PARAM));
    return { page: "order", receipt, ...handoff, ...(to > 0 && { shipBy: to }), mode };
  }
  return { page: "other", mode };
}

const text = (el: Element) => ((el as HTMLElement).innerText ?? el.textContent ?? "").trim();
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface Timing {
  timeoutMs?: number;
  stepMs?: number;
  pauseMs?: number;
}

export async function waitFor<T>(
  probe: () => T | null | undefined | false,
  { timeoutMs = 15000, stepMs = 250 }: Timing = {},
): Promise<T | null> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const value = probe();
    if (value) return value;
    if (Date.now() >= end) return null;
    await sleep(stepMs);
  }
}

// ---------------------------------------------------------------------------
// Conversation

/** The order, from the sidebar's "#<receipt>" link: the receipt id (spike 6). A guest buyer's
 * conversation has no sidebar, so then from Etsy's page data, only while that data is the
 * conversation's in the address bar. */
export function receiptOnPage(doc: Document): number | null {
  const link = doc.querySelector(SEL.orderLink);
  if (!link) return receiptInPageData(doc);
  const found =
    /#(\d{6,})/.exec(link.textContent ?? "")?.[1] ??
    /\/your\/orders\/(\d+)/.exec(link.getAttribute("href") ?? "")?.[1];
  return found ? Number(found) : null;
}

/** The page data a conversation loads with names its conversation first and its order as the
 * `context` (seen 2026-12-23 on a guest's conversation). Etsy can move to another conversation
 * without a reload, so data whose conversation isn't the address bar's names no order. */
function receiptInPageData(doc: Document): number | null {
  const shown = /^\/messages\/(\d+)/.exec(doc.location?.pathname ?? "")?.[1];
  if (!shown) return null;
  for (const script of doc.querySelectorAll("script")) {
    const data = script.textContent ?? "";
    const receipt = /"context":\{"receipt":\{"receipt_id":(\d+)/.exec(data)?.[1];
    if (!receipt) continue;
    return /"conversation_id":(\d+)/.exec(data)?.[1] === shown ? Number(receipt) : null;
  }
  return null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAY_MS = 86_400_000;

/** Etsy's date header ("Tue, Dec 1", "Today", "Yesterday") as a local day. */
function dayOf(label: string | null, now: Date): Date | null {
  const l = label?.trim().toLowerCase();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (l === "today") return today;
  if (l === "yesterday") return new Date(today.getTime() - DAY_MS);
  const m = /([a-z]{3})[a-z]*\.? (\d{1,2})(?:,? (\d{4}))?/.exec(l ?? "");
  const month = MONTHS.indexOf(m?.[1] ?? "");
  if (!m || month < 0) return null;
  const day = new Date(Number(m[3] ?? now.getFullYear()), month, Number(m[2]));
  if (!m[3] && day.getTime() > now.getTime()) day.setFullYear(day.getFullYear() - 1);
  return day;
}

function at(day: Date | null, time: string | null): Date | null {
  const m = /(\d{1,2}):(\d{2})\s*([ap])\.?m/i.exec(time ?? "");
  if (!day || !m) return null;
  const hours = (Number(m[1]) % 12) + (m[3]?.toLowerCase() === "p" ? 12 : 0);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), hours, Number(m[2]));
}

/** FNV-1a: seller messages have no Etsy id in the page, so they get one from what they say. */
function hash(value: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

/** The photos a buyer attached in `scope`, as the full-size URL when Etsy links one. */
export function attachmentsIn(scope: Element): string[] {
  const urls = [...scope.querySelectorAll<HTMLImageElement>(SEL.attachmentImage)].map(
    (img) => img.closest<HTMLAnchorElement>(SEL.attachmentLink)?.href ?? img.src,
  );
  return [...new Set(urls)];
}

interface Day {
  day: Date | null;
  label: string | null;
}

/** The messages Etsy has rendered, oldest first. Long threads load older messages only on
 * scroll; the app deduplicates by id, so a later capture can add them. A buyer's photo with
 * no words is a message of its own, carrying its attachments. */
export function readThread(doc: Document, now: Date): CapturedMessage[] | null {
  const list = doc.querySelector(SEL.messageList);
  return list ? readRows(list, now).map(({ message }) => message) : null;
}

/** How much of two messages' words must match for them to be one message: the app's own
 * `SAME_MESSAGE` (core/conversations/conversation.py). */
const SAME_MESSAGE = 0.85;

/** Etsy shows a link without its scheme (seen 2026-12-22), and its line breaks don't count. */
const wordsShown = (message: string) => message.replace(/https?:\/\//gi, "").split(/\s+/).filter(Boolean);

/** Whether Etsy's `shown` is the message `sent`. Not letter for letter: Etsy may show a part of
 * it its own way, and a message that went but isn't recognised would be sent twice. */
export function sameMessage(shown: string, sent: string): boolean {
  const [a, b] = [wordsShown(shown), wordsShown(sent)];
  const left = [...b];
  const shared = a.filter((word) => {
    const at = left.indexOf(word);
    if (at >= 0) left.splice(at, 1);
    return at >= 0;
  });
  return a.length > 0 && (2 * shared.length) / (a.length + b.length) >= SAME_MESSAGE;
}

export interface Posted {
  message: CapturedMessage;
  /** Etsy shows that it didn't go. */
  unsent: boolean;
}

/** The thread's seller messages that are `words`, oldest first. */
export function sellerPosts(doc: Document, now: Date, words: string): Posted[] {
  const list = doc.querySelector(SEL.messageList);
  if (!list) return [];
  return readRows(list, now)
    .filter(({ message }) => message.sender === "seller" && sameMessage(message.text, words))
    .map(({ row, message }) => ({ message, unsent: markedUnsent(row) }));
}

/** An alert in the row, or words beside its messages saying one didn't go. */
function markedUnsent(row: Element): boolean {
  if (row.querySelector('[role="alert"]')) return true;
  const beside = row.cloneNode(true) as Element;
  for (const label of beside.querySelectorAll(SEL.srOnly)) {
    if (text(label) === LABEL.message) label.nextElementSibling?.remove();
  }
  return SEL.unsentMark.test(beside.textContent ?? "");
}

function readRows(list: Element, now: Date) {
  const messages: { row: Element; part: Element; message: CapturedMessage }[] = [];
  const repeats = new Map<string, number>();
  let when: Day = { day: null, label: null };
  for (const row of list.children) {
    const labels = [...row.querySelectorAll(SEL.srOnly)];
    const date = labels.find((l) => text(l) === LABEL.date)?.nextElementSibling;
    if (date) when = { label: text(date), day: dayOf(text(date), now) };
    for (const part of messageParts(row, labels)) {
      messages.push({ row, part, message: readMessage(row, part, when, repeats) });
    }
  }
  return messages;
}

function threadScroller(list: Element): HTMLElement | null {
  for (let el = list as HTMLElement | null; el; el = el.parentElement) {
    if (el.scrollHeight > el.clientHeight && /^(auto|scroll)$/.test(getComputedStyle(el).overflowY)) {
      return el;
    }
  }
  return null;
}

/** Etsy can prepend older rows only after a scroll to the top of the conversation. */
export async function readOrderHistory(
  doc: Document, now: Date, { timeoutMs = 10_000, pauseMs = 1_500, stepMs = 100 }: Timing = {},
): Promise<{ messages: CapturedMessage[]; historyPending: boolean }> {
  const list = doc.querySelector(SEL.messageList);
  if (!list) return { messages: [], historyPending: true };
  const scroller = threadScroller(list);
  const order = doc.querySelector(SEL.orderLink);
  const start = order && dayOf(text(order), now)?.getTime();
  const deadline = Date.now() + timeoutMs;
  let rows = readRows(list, now);
  while (scroller && Date.now() < deadline) {
    if (start && rows.some(({ message }) => message.at && Date.parse(message.at) < start)) break;
    const first = list.firstElementChild;
    scroller.scrollTop = 0;
    const older = await waitFor(
      () => list.firstElementChild !== first,
      { stepMs, timeoutMs: Math.min(pauseMs, Math.max(0, deadline - Date.now())) },
    );
    if (!older) return { messages: rows.map(({ message }) => message), historyPending: true };
    const rendered = readRows(list, now);
    const ids = new Set(rendered.map(({ message }) => message.id));
    const parts = new Map(rendered.map(({ part, message }) => [part, message]));
    rows = [...rendered, ...rows.filter(({ message, part }) => !ids.has(message.id) && !datedRow(message, parts.get(part)))];
  }
  return { messages: rows.map(({ message }) => message), historyPending: Boolean(scroller && Date.now() >= deadline) };
}

function datedRow(before: CapturedMessage, after: CapturedMessage | undefined): boolean {
  return before.at === null && after?.at != null && before.sender === after.sender && before.text === after.text;
}

function messageParts(row: Element, labels: Element[]): Element[] {
  const said = labels.filter((label) => text(label) === LABEL.message);
  return said.length > 0 ? said : photoOnly(row);
}

/** A buyer row with photos and no "Message:" label: its bubble stands in for the label. */
function photoOnly(row: Element): Element[] {
  if (!row.querySelector(SEL.avatar) && !row.querySelector(SEL.buyerBubble)) return [];
  return attachmentsIn(row).length > 0 ? [row.querySelector(SEL.buyerBubble) ?? row] : [];
}

function readMessage(
  row: Element,
  part: Element,
  { day, label }: Day,
  repeats: Map<string, number>,
): CapturedMessage {
  const bubble = part.closest(SEL.buyerBubble);
  const sender = bubble || row.querySelector(SEL.avatar) ? "buyer" : "seller";
  const said = text(part) === LABEL.message;
  const body = said && part.nextElementSibling ? text(part.nextElementSibling) : "";
  const time = row.querySelector(SEL.timestamp)?.textContent?.trim() ?? null;
  const sent = at(day, time);
  const pictures = sender === "buyer" ? attachmentsIn(bubble ?? row) : [];
  let id = bubble?.id.replace(/\D/g, "");
  if (!id) {
    const key = `${day ? day.toDateString() : label}|${time}|${body}|${pictures.join(" ")}`;
    const n = (repeats.get(key) ?? 0) + 1;
    repeats.set(key, n);
    id = `${sender}-${hash(key)}${n > 1 ? `-${n}` : ""}`;
  }
  const message: CapturedMessage = { id, sender, text: body, at: sent ? sent.toISOString() : null };
  return pictures.length > 0 ? { ...message, attachments: pictures } : message;
}

/** Etsy's Send, found by its text near the reply box: the assist sits clear of it, and
 * etsy/send.ts presses it for an approved message. */
export function sendButton(box: HTMLElement): HTMLElement | null {
  for (let scope = box.parentElement; scope; scope = scope.parentElement) {
    const found = [...scope.querySelectorAll<HTMLElement>("button")].find((b) => SEL.send.test(text(b)));
    if (found) return found;
  }
  return null;
}

/** Climbs from `el` while its parent holds no other control, so it stops at the item that
 * sits beside Etsy's icon buttons, however deep Etsy wraps it. */
function itemOf(el: HTMLElement, stop: HTMLElement): HTMLElement {
  let item = el;
  for (let parent = item.parentElement; parent && parent !== stop; parent = parent.parentElement) {
    const others = [...parent.children].some((c) => c !== item && c.querySelector("button, input"));
    if (others) break;
    item = parent;
  }
  return item;
}

export interface ReplyBox {
  /** The reply box: the nearest element holding both the text field and Send. */
  box: HTMLElement;
  /** The toolbar item the status chip goes before: "Create custom order" with its divider,
   * after Etsy's icon buttons (seen on 2026-12-03). */
  before: HTMLElement;
}

/** Where the reply-box assist goes (interactions, *Etsy extension*): the status chip in the
 * toolbar, after Etsy's own icon buttons and before "Create custom order", and the tray just
 * above the box. Null when Etsy's markup doesn't match, and the panel floats instead. */
export function replyBox(doc: Document): ReplyBox | null {
  const field = composeBox(doc);
  const send = field && sendButton(field);
  if (!field || !send) return null;
  let box = send.parentElement;
  while (box && !box.contains(field)) box = box.parentElement;
  if (!box) return null;
  const customOrder = [...box.querySelectorAll<HTMLElement>("button")].find((b) => SEL.customOrder.test(text(b)));
  if (!customOrder || customOrder.contains(field)) return null;
  const before = itemOf(customOrder, box);
  // Etsy's icon buttons come first; without them this isn't the toolbar we know.
  const icons = before.previousElementSibling;
  if (!icons?.querySelector("button") && icons?.tagName !== "BUTTON") return null;
  if (before.contains(field) || before.contains(send)) return null;
  return { box, before };
}

/** Puts the tray above the reply box and the chip in its toolbar row; again whenever Etsy
 * re-renders the box and drops them. False when the reply box isn't one we know. */
export function placeInReplyBox(doc: Document, tray: HTMLElement, chip: HTMLElement): boolean {
  const found = replyBox(doc);
  if (!found) return false;
  if (found.box.previousElementSibling !== tray) found.box.before(tray);
  if (chip.nextElementSibling !== found.before) found.before.before(chip);
  return true;
}

/** The fallback without a reply box we know: a panel fixed at the top of the page, away from
 * the reply box and Send. */
export function placeFloating(doc: Document, host: HTMLElement) {
  if (!host.isConnected) doc.documentElement.append(host);
}

export function messageCount(doc: Document): number {
  const list = doc.querySelector(SEL.messageList);
  if (!list) return 0;
  return [...list.children].reduce(
    (total, row) => total + messageParts(row, [...row.querySelectorAll(SEL.srOnly)]).length,
    0,
  );
}

/** The conversation's messages, once Etsy has rendered them; null when they never came. */
export const threadLoaded = (doc: Document, timing: Timing = {}) =>
  waitFor(() => doc.querySelector(SEL.messageList), timing);

/** Etsy can show more messages after either a new send or a scroll into older history. */
export function watchThread(doc: Document, onNew: () => void, { stepMs = 2000 }: Timing = {}) {
  let seen = messageCount(doc);
  const timer = setInterval(() => {
    const count = messageCount(doc);
    if (count > seen) onNew();
    seen = count;
  }, stepMs);
  return () => clearInterval(timer);
}

// ---------------------------------------------------------------------------
// Reply box

export type Attach = (input: HTMLInputElement, file: File) => void;

/** What worked in spike 6: Etsy's own file input, through a DataTransfer. */
const attachThroughInput: Attach = (input, file) => {
  const transfer = new DataTransfer();
  transfer.items.add(file);
  input.files = transfer.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
};

/** Etsy's reply box is Preact: the native setter and an `input` event reach its state. */
export function fill(box: HTMLTextAreaElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(box, value);
  box.dispatchEvent(new Event("input", { bubbles: true }));
  box.focus();
}

/** The reply box in `root`: a conversation's, or the one an order's *Message buyer* opens. */
export const composeBox = (root: ParentNode) =>
  root.querySelector<HTMLTextAreaElement>(SEL.compose) ??
  root.querySelector<HTMLTextAreaElement>(SEL.composeFallback);

export type InsertResult = { ok: true } | { ok: false; error: string };

/** Attach the files one at a time (Etsy's input takes one), each uploaded before the next,
 * then fill the text. The seller presses Send. */
const LEFT = "The conversation changed during the insert. Open the order's conversation and insert again.";

/** ``stillHere`` is checked before each step: the seller can open another buyer's
 * conversation while an upload runs, and that buyer must never get this proof. */
export async function insertProof(
  root: Document | HTMLElement,
  { files, text: message }: { files: File[]; text: string },
  { attach = attachThroughInput, stillHere = () => true, ...timing }: Timing & {
    attach?: Attach;
    stillHere?: () => boolean;
  } = {},
): Promise<InsertResult> {
  const input = root.querySelector<HTMLInputElement>(SEL.fileInput);
  const box = composeBox(root);
  const page = root instanceof Document ? root : root.ownerDocument;
  if (!input || !box) return { ok: false, error: "Etsy's reply box wasn't found." };
  if (box.value.trim()) return { ok: false, error: "The reply box already has text. Clear it first." };
  if (root.querySelector(SEL.anyChip)) {
    return { ok: false, error: "An attachment is already waiting. Remove it first." };
  }
  for (const file of files) {
    if (!stillHere()) return { ok: false, error: LEFT };
    attach(input, file);
    const seen = await waitFor(() => {
      if (root.querySelector(chipFor(file.name))) return "attached";
      return page.body.textContent?.includes(SEL.uploadError) ? "refused" : null;
    }, { timeoutMs: 20000, ...timing });
    if (seen === "refused") return { ok: false, error: `Etsy refused ${file.name}.` };
    if (!seen) return { ok: false, error: `Etsy didn't show ${file.name} as attached.` };
  }
  if (!stillHere()) return { ok: false, error: LEFT };
  fill(box, message);
  return { ok: true };
}

export function undoInsert(doc: Document, names: string[]) {
  for (const name of names) {
    const chip = doc.querySelector<HTMLElement>(chipFor(name));
    if (chip) press(chip);
  }
  const box = composeBox(doc);
  if (box) fill(box, "");
}

// ---------------------------------------------------------------------------
// Inbox

/** The inbox's conversation cards, once Etsy has rendered them; null when they never came. */
export const inboxLoaded = (doc: Document, timing: Timing = {}) =>
  waitFor(() => doc.querySelector(SEL.inboxRow), { timeoutMs: 10000, ...timing });

export function listInbox(doc: Document): { conversationId: string; unread: boolean }[] {
  return [...doc.querySelectorAll(SEL.inboxRow)].map((row) => ({
    conversationId: /\/messages\/(\d+)/.exec(row.getAttribute("href") ?? "")?.[1] ?? "",
    unread: isUnread(row),
  }));
}

export function nextInboxPage(doc: Document, current: URL): string | null {
  const href = doc.querySelector('main a[rel="next"], main a[aria-label="Next page"]')?.getAttribute("href");
  if (!href) return null;
  const next = new URL(href, current);
  if (next.origin !== current.origin || next.pathname !== current.pathname || next.search === current.search) {
    return null;
  }
  next.hash = "";
  return next.href;
}

/** The card's first label reads "read message" or "unread message"; a replied card has a
 * second one, "You have replied to this message". */
const isUnread = (row: Element | null) =>
  [...(row?.querySelectorAll(SEL.srOnly) ?? [])].some((l) =>
    text(l).toLowerCase().startsWith(LABEL.unread),
  );

/** Etsy ignores a bare element.click() on its bulk actions; a real click's events work. */
export function press(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  const init = { bubbles: true, cancelable: true, composed: true, button: 0 };
  const point = { ...init, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 };
  const Pointer = typeof PointerEvent === "function" ? PointerEvent : MouseEvent;
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
    const Event = type.startsWith("pointer") ? Pointer : MouseEvent;
    el.dispatchEvent(new Event(type, { ...point, pointerId: 1, pointerType: "mouse" }));
  }
}

const rowLink = (doc: Document, id: string) =>
  doc.querySelector(`${SEL.inboxRow}[href="/messages/${id}"]`);

function checkboxFor(row: Element | null): HTMLInputElement | null {
  let el = row?.parentElement ?? null;
  for (let i = 0; el && i < 8; i++, el = el.parentElement) {
    if (el.querySelectorAll(SEL.inboxRow).length > 1) return null; // past the card: the list
    const box =
      el.querySelector<HTMLInputElement>(SEL.rowCheckbox) ??
      el.querySelector<HTMLInputElement>('input[type="checkbox"]');
    if (box) return box;
  }
  return null;
}

/** The inbox toolbar's "Mark Unread", or a control named so by its label or tooltip. */
function markUnreadButton(doc: Document): HTMLElement | undefined {
  return [...doc.querySelectorAll<HTMLElement>("button")].find((b) =>
    [text(b), b.getAttribute("aria-label"), b.getAttribute("title")].some((name) =>
      SEL.markUnread.test(name?.trim() ?? ""),
    ),
  );
}

export interface Restored {
  ok: boolean;
  results: Record<string, "unread" | "not listed" | "not confirmed">;
}

/** Put back the unread marks the hourly check cleared by opening conversations (seller
 * decision 1): tick each row, then Etsy's bulk *Mark Unread*. */
export async function markUnread(doc: Document, ids: string[], timing: Timing = {}): Promise<Restored> {
  await inboxLoaded(doc, timing);
  const results: Restored["results"] = {};
  const picked = ids.filter((id) => {
    const box = checkboxFor(rowLink(doc, id));
    if (!box) results[id] = "not listed";
    else if (!box.checked) box.click();
    return Boolean(box);
  });
  const button = markUnreadButton(doc);
  if (!picked.length || !button) return { ok: false, results };
  await sleep(timing.pauseMs ?? 600); // Etsy needs a moment to register the ticks
  press(button);
  const done = await waitFor(() => picked.every((id) => isUnread(rowLink(doc, id))), {
    timeoutMs: 10000,
    ...timing,
  });
  for (const id of picked) results[id] = done ? "unread" : "not confirmed";
  return { ok: Boolean(done), results };
}
