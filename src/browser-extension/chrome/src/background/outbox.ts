// Sending the messages the seller approved in the app (ADR-0079). Chrome can stop the worker
// between any two steps, so nothing waits in memory: the minute poll claims one approved
// message and opens its page in a background tab, the tab's content script asks for its job
// and reports how it went, and the report closes the tab. A tab that never reports is given
// up at a later poll: as *couldn't confirm* once its page took the job, never as sent.
import type { AppClient, CapturedMessage, OutboxSend } from "../api";
import { OUTBOX_PARAM } from "../etsy/page";
import type { SendOutcome } from "../etsy/send";
import type { Store } from "./store";

const ETSY = "https://www.etsy.com";
const TASK = "outboxTask";
/** A send's tab that hasn't reported by then is given up: under the app's five-minute claim. */
export const OUTBOX_TAB_MS = 3 * 60_000;
export const GAVE_UP = "The send didn't finish in Chrome: the tab closed or the PC slept.";
export const NEVER_LOADED = "Etsy's page never loaded in Chrome, so nothing was sent.";

export interface OutboxTask {
  send: OutboxSend;
  /** The background tab; null between the claim and the tab opening. */
  tab: number | null;
  at: number;
  /** The tab's page asked for its job, so it may have pressed Send. */
  started?: boolean;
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

/** At each poll: gives up a tab that never reported, then starts the oldest approved message
 * while no other send runs. Returns the receipt it started, else null. */
export async function startOutbox(deps: OutboxDeps, sends: OutboxSend[]): Promise<number | null> {
  const running = await current(deps);
  if (running && deps.now() - running.at < OUTBOX_TAB_MS) return null;
  if (running) {
    const pressed = running.started === true;
    await finish(deps, running, { ok: false, error: pressed ? GAVE_UP : NEVER_LOADED, maybeSent: pressed });
  }
  const [send] = sends;
  if (!send) return null;
  try {
    await deps.app.outboxClaim(send.receipt);
  } catch {
    return null; // another Chrome claimed it, or the seller cancelled it since the poll
  }
  const task: OutboxTask = { send, tab: null, at: deps.now() };
  await deps.store.set(key(deps), task);
  try {
    const tab = await deps.tabs.open(outboxUrl(send, deps.etsyUrl));
    await deps.store.set(key(deps), { ...task, tab });
  } catch (error) {
    await finish(deps, task, { ok: false, error: `Chrome didn't open Etsy: ${error instanceof Error ? error.message : String(error)}`, maybeSent: false });
  }
  return send.receipt;
}

/** The job for the tab that asks: null when this tab sends nothing. From then on the tab may
 * press Send, so a tab that goes quiet is given up as maybe sent. */
export async function jobFor(deps: TaskDeps, tab: number | undefined): Promise<OutboxSend | null> {
  const task = await current(deps);
  if (!task || tab === undefined || task.tab !== tab) return null;
  if (!task.started) await deps.store.set(key(deps), { ...task, started: true });
  return task.send;
}

/** The tab's report: the app hears it, then the tab closes. `conversation` is the address's
 * id when the tab ended on a conversation. */
export async function outboxDone(
  deps: OutboxDeps, tab: number | undefined, outcome: SendOutcome, conversation: string | null = null,
): Promise<void> {
  const task = await current(deps);
  if (!task || tab === undefined || task.tab !== tab) return;
  await finish(deps, task, outcome, conversation);
}

async function finish(deps: OutboxDeps, task: OutboxTask, outcome: SendOutcome, conversation: string | null = null) {
  const { receipt } = task.send;
  await deps.store.set(key(deps), null);
  try {
    await report(deps, receipt, outcome, conversation);
  } catch (error) {
    console.warn("studio assist: the app didn't take the send's report", receipt, error);
  } finally {
    if (task.tab !== null) await deps.tabs.close(task.tab).catch(() => {});
  }
}

async function report(deps: OutboxDeps, receipt: number, outcome: SendOutcome, conversation: string | null) {
  if (!outcome.ok) {
    await deps.app.outboxFailed(receipt, { error: outcome.error, maybe_sent: outcome.maybeSent });
    return;
  }
  const { message } = outcome;
  try {
    await deps.app.outboxSent(receipt, message ? { message_id: message.id, text: message.text, at: message.at ?? null } : { text: "" });
  } finally {
    if (outcome.messages.length) await deps.capture(receipt, outcome.messages, conversation);
  }
}
