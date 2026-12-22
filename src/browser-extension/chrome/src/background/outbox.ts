// Sending the messages the seller approved in the app (ADR-0079). Chrome can stop the worker
// between any two steps, so nothing waits in memory: the minute poll claims one approved
// message and opens its page in a background tab, the tab's content script asks for its job
// and reports how it went, and the report closes the tab. A tab that never reports is given
// up at a later poll: as *couldn't confirm* once its page noted a press, never as sent.
import type { AppClient, CapturedMessage, OutboxSend } from "../api";
import { ETSY, failed, sendPlace, type SendFrom, type SendOutcome } from "../etsy/send";
import type { Store } from "./store";

const TASK = "outboxTask";
/** A send's tab that hasn't reported by then is given up: under the app's five-minute claim. */
export const OUTBOX_TAB_MS = 3 * 60_000;
export const GAVE_UP = "The send didn't finish in Chrome: the tab closed or the PC slept.";
export const NEVER_LOADED = "Etsy's page never loaded in Chrome, so nothing was sent.";
export const STOPPED = "The send stopped in Chrome before Send was pressed, so nothing was sent.";

export interface OutboxTask {
  send: OutboxSend;
  /** The app's name for the claim, which the report repeats. */
  claim: string;
  /** The Etsy page it goes from, decided once at the claim. */
  from: SendFrom;
  /** The background tab; null between the claim and the tab opening, and once it reported. */
  tab: number | null;
  at: number;
  /** The tab's page asked for its job. */
  started?: boolean;
  /** The tab is about to press, or pressed, Etsy's button for this claim: it may have gone. */
  pressed?: boolean;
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
  /** Etsy's origin, or the buyer simulator's that stands in for it: the shop's own. */
  etsy: string;
}

/** Etsy's sends and each buyer simulator's keep their own task. */
type TaskDeps = Pick<OutboxDeps, "store" | "etsy">;
const key = ({ etsy }: TaskDeps) => (etsy === ETSY ? TASK : `${TASK}:${etsy}`);
const current = (deps: TaskDeps) => deps.store.get<OutboxTask | null>(key(deps));

/** While any shop's send runs the extension mustn't reload itself: the page's script would
 * lose its way to report, and the new one would start the same send again beside it. Each
 * shop holds it until its own send ends, by its Etsy's origin. */
const SENDING = "outboxSending";
const holds = async (store: Store) => (await store.get<Record<string, number>>(SENDING)) ?? {};
const hold = async (deps: TaskDeps, until: number) => deps.store.set(SENDING, { ...(await holds(deps.store)), [deps.etsy]: until });
export const outboxRunning = async (store: Store, now: number) => Object.values(await holds(store)).some((until) => now < until);

let last: Promise<unknown> = Promise.resolve();

/** One step on the task at a time: each reads the task and writes it back. */
function serially<T>(step: () => Promise<T>): Promise<T> {
  const done = last.then(step);
  last = done.catch(() => {});
  return done;
}

/** At each poll: gives up a tab that never reported, then starts the oldest approved message
 * while no other send runs. Returns the receipt it started, else null. One at a time: the
 * minute's poll and the end of a send both start the next, and would claim one each. */
export function startOutbox(deps: OutboxDeps, sends: OutboxSend[]): Promise<number | null> {
  return serially(() => start(deps, sends));
}

async function start(deps: OutboxDeps, sends: OutboxSend[]): Promise<number | null> {
  const running = await current(deps);
  if (running && !running.ended && deps.now() - running.at < OUTBOX_TAB_MS) return null;
  if (running) await finish(deps, running, running.ended ?? givenUp(running));
  if (await current(deps)) return null; // the app still can't be told
  const claimed = await claimFirst(deps.app, sends);
  if (!claimed) return null;
  const { from, url } = sendPlace(claimed.send, deps.etsy);
  const task: OutboxTask = { ...claimed, from, tab: null, at: deps.now() };
  await deps.store.set(key(deps), task);
  await hold(deps, task.at + OUTBOX_TAB_MS);
  try {
    const tab = await deps.tabs.open(url);
    await deps.store.set(key(deps), { ...task, tab });
  } catch (error) {
    const why = `Chrome didn't open Etsy: ${error instanceof Error ? error.message : String(error)}`;
    await finish(deps, task, { outcome: failed(why), conversation: null });
  }
  return task.send.receipt;
}

function givenUp({ started, pressed }: OutboxTask): Ended {
  if (pressed) return { outcome: failed(GAVE_UP, true), conversation: null };
  return { outcome: failed(started ? STOPPED : NEVER_LOADED), conversation: null };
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
  claim: string;
  from: SendFrom;
  /** This claim was pressed on an earlier load of the tab: nothing may be pressed again. */
  pressed: boolean;
  /** When the send is given up, so nothing may be pressed any more. */
  until: number;
}

type JobDeps = TaskDeps & Pick<OutboxDeps, "now">;

/** The task of the tab that asks, while it may still send; null when this tab sends nothing,
 * or the send is given up (the PC slept). */
async function taskOf(deps: JobDeps, tab: number | undefined): Promise<OutboxTask | null> {
  const task = await current(deps);
  if (!task || tab === undefined || task.tab !== tab || task.ended) return null;
  return deps.now() < task.at + OUTBOX_TAB_MS ? task : null;
}

/** The job for the tab that asks, again after the tab reloads. */
export async function jobFor(deps: JobDeps, tab: number | undefined): Promise<OutboxJob | null> {
  const task = await taskOf(deps, tab);
  if (!task) return null;
  if (!task.started) await deps.store.set(key(deps), { ...task, started: true });
  const { send, claim, from, pressed = false } = task;
  return { send, claim, from, pressed, until: task.at + OUTBOX_TAB_MS };
}

/** The tab is about to press for `claim`: noted before the press, so a reload presses nothing
 * and a tab that goes quiet is given up as maybe sent. False when this tab may not press. */
export function outboxPressing(deps: JobDeps, tab: number | undefined, claim: string): Promise<boolean> {
  return serially(async () => {
    const task = await taskOf(deps, tab);
    if (!task || task.claim !== claim) return false;
    await deps.store.set(key(deps), { ...task, pressed: true });
    return true;
  });
}

/** The tab's report: the app hears it, then the tab closes. `conversation` is the address's
 * id when the tab ended on a conversation. */
export function outboxDone(
  deps: OutboxDeps, tab: number | undefined, outcome: SendOutcome, conversation: string | null = null,
): Promise<void> {
  return serially(async () => {
    const task = await current(deps);
    if (!task || tab === undefined || task.tab !== tab) return;
    await finish(deps, task, { outcome, conversation });
  });
}

/** Tells the app and closes the tab. An app that can't be reached (it is restarting) hears it
 * at the next poll; one that refuses has moved on. */
async function finish(deps: OutboxDeps, task: OutboxTask, ended: Ended) {
  await deps.store.set(key(deps), { ...task, tab: null, ended });
  await hold(deps, 0);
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
