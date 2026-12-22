// Sending the messages the seller approved in the app (ADR-0079). Chrome can stop the worker
// between any two steps, so nothing waits in memory: the minute poll claims one approved
// message and opens its page in a background tab, the tab's content script asks for its job
// and reports how it went, and the report closes the tab. A tab that never reports is given
// up at a later poll: as *couldn't confirm* once its page took the job, never as sent.
import type { AppClient, CapturedMessage, OutboxSend } from "../api";
import { OUTBOX_PARAM } from "../etsy/page";
import { failed, type SendOutcome } from "../etsy/send";
import type { Store } from "./store";

const ETSY = "https://www.etsy.com";
const TASK = "outboxTask";
/** A send's tab that hasn't reported by then is given up: under the app's five-minute claim. */
export const OUTBOX_TAB_MS = 3 * 60_000;
export const GAVE_UP = "The send didn't finish in Chrome: the tab closed or the PC slept.";
export const NEVER_LOADED = "Etsy's page never loaded in Chrome, so nothing was sent.";

export interface OutboxTask {
  send: OutboxSend;
  /** The app's name for the claim, which the report repeats. */
  claim: string;
  /** The background tab; null between the claim and the tab opening, and once it reported. */
  tab: number | null;
  at: number;
  /** The tab's page asked for its job, so it may have pressed Send. */
  started?: boolean;
  /** How it went, kept until the app has heard it. */
  ended?: Ended;
}

interface Ended {
  outcome: SendOutcome;
  conversation: string | null;
}

export interface OutboxDeps {
  app: AppClient;
  store: Store;
  now: () => number;
  tabs: { open(url: string): Promise<number>; close(tab: number): Promise<void> };
  /** Records the conversation the tab read back, as any capture does. */
  capture(receipt: number, messages: CapturedMessage[], conversation: string | null): Promise<unknown>;
  /** Etsy, or a buyer simulator standing in for it. */
  etsyUrl?: string;
}

/** The page a send starts on: the buyer's conversation, else the order, whose own *Message
 * buyer* starts one; a new ship-by date is moved on the order. Etsy sends the bare orders
 * address on to the order's tab, open or completed, with this hash kept (seen 2026-12-21). */
export function outboxUrl(send: OutboxSend, etsy = ETSY): string {
  const hash = `#${OUTBOX_PARAM}=${send.receipt}`;
  if (send.conversation_id !== null && send.kind !== "ship-by-extended") {
    return `${etsy}/messages/${send.conversation_id}${hash}`;
  }
  return `${etsy}/your/orders/sold?order_id=${send.receipt}${hash}`;
}

/** Etsy's sends and a buyer simulator's each keep their own task. */
type TaskDeps = Pick<OutboxDeps, "store" | "etsyUrl">;
const key = ({ etsyUrl }: TaskDeps) => (etsyUrl ? `${TASK}:${etsyUrl}` : TASK);
const current = (deps: TaskDeps) => deps.store.get<OutboxTask | null>(key(deps));

/** While a send runs the extension mustn't reload itself: the page's script would lose its
 * way to report, and the new one would start the same send again beside it. */
const SENDING_UNTIL = "outboxSendingUntil";
export const outboxRunning = async (store: Store, now: number) => now < ((await store.get<number>(SENDING_UNTIL)) ?? 0);

let last: Promise<unknown> = Promise.resolve();

/** At each poll: gives up a tab that never reported, then starts the oldest approved message
 * while no other send runs. Returns the receipt it started, else null. One at a time: the
 * minute's poll and the end of a send both start the next, and would claim one each. */
export function startOutbox(deps: OutboxDeps, sends: OutboxSend[]): Promise<number | null> {
  const started = last.then(() => start(deps, sends));
  last = started.catch(() => {});
  return started;
}

async function start(deps: OutboxDeps, sends: OutboxSend[]): Promise<number | null> {
  const running = await current(deps);
  if (running && !running.ended && deps.now() - running.at < OUTBOX_TAB_MS) return null;
  if (running) await finish(deps, running, running.ended ?? givenUp(running));
  if (await current(deps)) return null; // the app still can't be told
  const claimed = await claimFirst(deps.app, sends);
  if (!claimed) return null;
  const task: OutboxTask = { ...claimed, tab: null, at: deps.now() };
  await deps.store.set(key(deps), task);
  await deps.store.set(SENDING_UNTIL, task.at + OUTBOX_TAB_MS);
  try {
    const tab = await deps.tabs.open(outboxUrl(task.send, deps.etsyUrl));
    await deps.store.set(key(deps), { ...task, tab });
  } catch (error) {
    const why = `Chrome didn't open Etsy: ${error instanceof Error ? error.message : String(error)}`;
    await finish(deps, task, { outcome: failed(why), conversation: null });
  }
  return task.send.receipt;
}

function givenUp({ started }: OutboxTask): Ended {
  return { outcome: started ? failed(GAVE_UP, true) : failed(NEVER_LOADED), conversation: null };
}

/** The first the app lets this Chrome send: another Chrome may have claimed one since the
 * poll, or the seller cancelled it, which mustn't hold up the rest. */
async function claimFirst(app: AppClient, sends: OutboxSend[]) {
  for (const { receipt } of sends) {
    const claimed = await app.outboxClaim(receipt).catch(() => null);
    if (claimed) return claimed;
  }
  return null;
}

export interface OutboxJob {
  send: OutboxSend;
  /** When the send is given up, so nothing may be pressed any more. */
  until: number;
}

/** The job for the tab that asks: null when this tab sends nothing, or its page came too
 * late (the PC slept). From then on the tab may press Send, so a tab that goes quiet is given
 * up as maybe sent. */
export async function jobFor(deps: TaskDeps & Pick<OutboxDeps, "now">, tab: number | undefined): Promise<OutboxJob | null> {
  const task = await current(deps);
  if (!task || tab === undefined || task.tab !== tab) return null;
  const until = task.at + OUTBOX_TAB_MS;
  if (deps.now() >= until) return null;
  if (!task.started) await deps.store.set(key(deps), { ...task, started: true });
  return { send: task.send, until };
}

/** The tab's report: the app hears it, then the tab closes. `conversation` is the address's
 * id when the tab ended on a conversation. */
export async function outboxDone(
  deps: OutboxDeps, tab: number | undefined, outcome: SendOutcome, conversation: string | null = null,
): Promise<void> {
  const task = await current(deps);
  if (!task || tab === undefined || task.tab !== tab) return;
  await finish(deps, task, { outcome, conversation });
}

/** Tells the app and closes the tab. An app that can't be reached (it is restarting) hears it
 * at the next poll; one that refuses has moved on. */
async function finish(deps: OutboxDeps, task: OutboxTask, ended: Ended) {
  await deps.store.set(key(deps), { ...task, tab: null, ended });
  await deps.store.set(SENDING_UNTIL, 0);
  try {
    await report(deps, task, ended);
    await deps.store.set(key(deps), null);
  } catch (error) {
    if (!unreachable(error)) await deps.store.set(key(deps), null);
    console.warn("studio assist: the app didn't take the send's report", task.send.receipt, error);
  } finally {
    if (task.tab !== null) await deps.tabs.close(task.tab).catch(() => {});
  }
}

/** What `fetch` throws when nothing answers. */
const unreachable = (error: unknown) => error instanceof TypeError;

async function report(deps: OutboxDeps, { send: { receipt }, claim }: OutboxTask, { outcome, conversation }: Ended) {
  if (!outcome.ok) {
    await deps.app.outboxFailed(receipt, { claim, error: outcome.error, maybe_sent: outcome.maybeSent });
    return;
  }
  const { message } = outcome;
  try {
    const read = message ? { message_id: message.id, text: message.text, at: message.at ?? null } : { text: "" };
    await deps.app.outboxSent(receipt, { claim, ...read });
  } finally {
    if (outcome.messages.length) await deps.capture(receipt, outcome.messages, conversation);
  }
}
