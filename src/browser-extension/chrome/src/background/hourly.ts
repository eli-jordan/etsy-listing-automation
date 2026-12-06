// The hourly check (design.md, *Hourly refresh*). The inbox shows no order numbers, so the
// check opens each unread conversation in a background tab to read its order and capture it,
// which clears Etsy's unread mark; it then marks them unread again from the inbox (seller
// decision 1, spike report). Skipped when the seller had Etsy open in the last hour.
import type { CaptureReport, CapturedMessage } from "../api";
import { REFRESH_HASH, RESTORE_HASH, type Restored } from "../etsy/page";
import type { Report } from "./send-flow";
import type { Store } from "./store";

export const INBOX_URL = "https://www.etsy.com/messages";
const HOUR = 3_600_000;
const LOCK_MS = 10 * 60_000;
const MAX_CONVERSATIONS = 10;
const RESTORE_IDS = "restoreIds";

/** The conversations whose unread marks the check is putting back: the background tab's
 * content script reads them on the restore page. */
export const restoreIds = async (store: Store) => (await store.get<string[]>(RESTORE_IDS)) ?? [];

/** What the content script in the background tab reports from each page. */
export interface TabResults {
  inbox: { rows: { conversationId: string; unread: boolean }[] };
  thread: { receipt: number | null; messages: CapturedMessage[] };
  restore: Restored;
}

export interface HourlyDeps {
  store: Store;
  now: () => number;
  tabs: {
    open(url: string): Promise<number>;
    go(tab: number, url: string): Promise<void>;
    close(tab: number): Promise<void>;
  };
  /** The tab's next report of this kind; null when it didn't come in time. */
  next<K extends keyof TabResults>(tab: number, kind: K): Promise<TabResults[K] | null>;
  capture(receipt: number | null, messages: CapturedMessage[], conversation: string | null): Promise<Report>;
  health(report: CaptureReport): Promise<unknown>;
  /** Throws when the app can't take a capture (down, or a build without these routes). */
  ready(): Promise<unknown>;
  /** Etsy's inbox, or a buyer simulator's stand-in for it. */
  inboxUrl?: string;
}

export interface HourlyResult {
  at: number;
  skipped?: string;
  unread?: number;
  opened?: number;
  replies?: number;
  restored?: boolean;
  error?: string;
}

export async function runHourly(deps: HourlyDeps, { force }: { force: boolean }): Promise<HourlyResult> {
  const { store, tabs } = deps;
  const at = deps.now();
  const lastSeen = (await store.get<number>("lastEtsySeen")) ?? 0;
  if (!force && at - lastSeen < HOUR) {
    return finish(store, { at, skipped: "Etsy was open in the last hour" });
  }
  if (at - ((await store.get<number>("hourlyRunning")) ?? 0) < LOCK_MS) {
    return { at, skipped: "A check is already running" };
  }
  try {
    await deps.ready(); // before any Etsy tab opens, so a check that can't land opens none
  } catch (error) {
    return finish(store, { at, error: describe(error) });
  }
  await store.set("hourlyRunning", at);
  let tab: number | null = null;
  try {
    tab = await tabs.open((deps.inboxUrl ?? INBOX_URL) + REFRESH_HASH);
    return await finish(store, await check(deps, tab, at));
  } catch (error) {
    return finish(store, { at, error: describe(error) });
  } finally {
    if (tab !== null) await tabs.close(tab).catch(() => {});
    await store.set("hourlyRunning", 0);
  }
}

async function check(deps: HourlyDeps, tab: number, at: number): Promise<HourlyResult> {
  const inbox = await deps.next(tab, "inbox");
  if (!inbox) throw new Error("The Etsy inbox didn't load: signed out, or Etsy changed its page.");
  await deps.health({ page: "inbox", messages: 0, conversations: inbox.rows.length });
  const unread = inbox.rows.filter((row) => row.unread).slice(0, MAX_CONVERSATIONS);
  const opened: string[] = [];
  let replies = 0;
  let failed: string | undefined;
  let restored = true;
  try {
    for (const row of unread) {
      const thread = await visit(deps, tab, `${deps.inboxUrl ?? INBOX_URL}/${row.conversationId}${REFRESH_HASH}`, "thread");
      opened.push(row.conversationId);
      if (!thread) continue;
      try {
        const report = await deps.capture(thread.receipt, thread.messages, row.conversationId);
        const buyers = new Set(thread.messages.filter((m) => m.sender === "buyer").map((m) => m.id));
        replies += report.recorded.filter((id) => buyers.has(id)).length;
      } catch (error) {
        failed ??= describe(error);
      }
    }
  } finally {
    // Opening a conversation cleared its unread mark, so the marks go back whatever failed.
    if (opened.length) restored = await restore(deps, tab, opened);
  }
  const result = { at, unread: unread.length, opened: opened.length, replies, restored };
  return failed ? { ...result, error: failed } : result;
}

async function restore(deps: HourlyDeps, tab: number, opened: string[]): Promise<boolean> {
  await deps.store.set(RESTORE_IDS, opened);
  return Boolean((await visit(deps, tab, (deps.inboxUrl ?? INBOX_URL) + RESTORE_HASH, "restore"))?.ok);
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Listen before navigating, so a fast page can't report before anyone waits. */
async function visit<K extends keyof TabResults>(deps: HourlyDeps, tab: number, url: string, kind: K) {
  const report = deps.next(tab, kind);
  await deps.tabs.go(tab, url);
  return report;
}

async function finish(store: Store, result: HourlyResult) {
  await store.set("lastHourly", result);
  return result;
}
