// The hourly check (design.md, *Hourly refresh*). The message list shows no order numbers, so the
// check opens conversations in a background tab to read their orders and messages. Opening a
// thread clears its Etsy unread mark, so the check restores the marks it found.
import type { CaptureReport, CapturedMessage } from "../api";
import { REFRESH_HASH, RESTORE_HASH, type Restored } from "../etsy/page";
import type { Report } from "./send-flow";
import type { Store } from "./store";

const MESSAGES_URL = "https://www.etsy.com/messages";
const ALL_MESSAGES_URL = `${MESSAGES_URL}/all`;
const LOCK_MS = 10 * 60_000;
const RESTORE_IDS = "restoreIds";

/** The conversations whose unread marks the check is putting back: the background tab's
 * content script reads them on the restore page. */
export const restoreIds = async (store: Store) => (await store.get<string[]>(RESTORE_IDS)) ?? [];

/** What the content script in the background tab reports from each page. */
export interface TabResults {
  inbox: { rows: { conversationId: string; unread: boolean }[]; nextPage?: string | null };
  thread: { receipt: number | null; messages: CapturedMessage[]; historyPending?: boolean };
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
  capture(
    receipt: number | null, messages: CapturedMessage[], conversation: string | null, historyComplete: boolean,
  ): Promise<Report>;
  health(report: CaptureReport): Promise<unknown>;
  /** Throws when the app can't take a capture (down, or a build without these routes). */
  ready(): Promise<unknown>;
  /** Etsy's inbox, or a buyer simulator's stand-in for it. */
  inboxUrl?: string;
}

interface InboxScan {
  unread: number;
  opened: number;
  replies: number;
  restored: boolean;
  error?: string;
}

export interface HourlyResult extends Partial<InboxScan> {
  at: number;
  skipped?: string;
}

export async function runHourly(deps: HourlyDeps): Promise<HourlyResult> {
  const result = await inInboxTab(deps, (tab, url, first) => check(deps, tab, deps.now(), url, first));
  if (!result.skipped) await deps.store.set("lastHourly", result);
  return result;
}

/** What the app watches after a send the extension couldn't see (a phone's). */
export interface SendWatch {
  conversations: number[];
  new_conversation: boolean;
}

/** A seller's new thread tops the inbox: a send that starts a conversation lands in these. */
const NEWEST = 3;

/**
 * The minute check after a send the extension couldn't see: only the watched conversations,
 * and while one isn't known, the inbox's newest threads. Null when nothing is watched. The
 * inbox's first page comes first, for the unread marks to restore.
 */
export async function runSendWatch(deps: HourlyDeps, watch: SendWatch): Promise<HourlyResult | null> {
  if (!watch.conversations.length && !watch.new_conversation) return null;
  return inInboxTab(deps, async (tab, url, inbox) => {
    if (!inbox) throw new Error("The Etsy inbox didn't load: signed out, or Etsy changed its page.");
    const known = new Set(watch.conversations.map(String));
    const rows = inbox.rows.filter(
      (row, index) => known.has(row.conversationId) || (watch.new_conversation && index < NEWEST),
    );
    const listed = new Set(inbox.rows.map((row) => row.conversationId));
    const offPage = [...known].filter((id) => !listed.has(id)).map((id) => ({ conversationId: id, unread: false }));
    return { at: deps.now(), ...(await checkPage(deps, tab, url, [...rows, ...offPage])) };
  });
}

/** ``work`` in a background tab on the inbox's first page, one check at a time. */
async function inInboxTab(
  deps: HourlyDeps,
  work: (tab: number, url: string, first: TabResults["inbox"] | null) => Promise<HourlyResult>,
): Promise<HourlyResult> {
  const { store, tabs } = deps;
  const at = deps.now();
  if (at - ((await store.get<number>("hourlyRunning")) ?? 0) < LOCK_MS) {
    return { at, skipped: "A check is already running" };
  }
  try {
    await deps.ready(); // before any Etsy tab opens, so a check that can't land opens none
  } catch (error) {
    return { at, error: describe(error) };
  }
  await store.set("hourlyRunning", at);
  let tab: number | null = null;
  try {
    const url = deps.inboxUrl ?? ALL_MESSAGES_URL;
    tab = await tabs.open(url + REFRESH_HASH);
    return await work(tab, url, await deps.next(tab, "inbox"));
  } catch (error) {
    return { at, error: describe(error) };
  } finally {
    if (tab !== null) await tabs.close(tab).catch(() => {});
    await store.set("hourlyRunning", 0);
  }
}

async function check(
  deps: HourlyDeps, tab: number, at: number, url: string, inbox: TabResults["inbox"] | null,
): Promise<HourlyResult> {
  const result: InboxScan = { unread: 0, opened: 0, replies: 0, restored: true };
  const pages = new Set<string>();
  const seen = new Set<string>();
  while (url && !pages.has(url)) {
    if (!inbox) throw new Error("The Etsy inbox didn't load: signed out, or Etsy changed its page.");
    pages.add(url);
    await deps.health({ page: "inbox", messages: 0, conversations: inbox.rows.length });
    const rows = inbox.rows.filter((row) => row.conversationId && !seen.has(row.conversationId));
    for (const row of rows) seen.add(row.conversationId);
    const page = await checkPage(deps, tab, url, rows);
    result.unread += page.unread;
    result.opened += page.opened;
    result.replies += page.replies;
    result.restored = result.restored && page.restored;
    if (page.error) result.error ??= page.error;
    url = inbox.nextPage ?? "";
    if (url && !pages.has(url)) inbox = await visit(deps, tab, url + REFRESH_HASH, "inbox");
  }
  return { at, ...result };
}

async function checkPage(
  deps: HourlyDeps, tab: number, url: string, rows: TabResults["inbox"]["rows"],
): Promise<InboxScan> {
  const unread: string[] = [];
  let opened = 0;
  let replies = 0;
  let failed: string | undefined;
  let restored = true;
  try {
    for (const row of rows) {
      await deps.store.set("hourlyRunning", deps.now());
      if (row.unread) unread.push(row.conversationId);
      const thread = await visit(deps, tab, `${deps.inboxUrl ?? MESSAGES_URL}/${row.conversationId}${REFRESH_HASH}`, "thread");
      opened++;
      if (!thread) {
        failed ??= "An Etsy conversation didn't load. Open it on Etsy and try again.";
        continue;
      }
      try {
        const report = await deps.capture(
          thread.receipt, thread.messages, row.conversationId, thread.historyPending === false,
        );
        if (thread.receipt && !report.notCustom && (thread.historyPending || report.historyVerified === false)) {
          failed ??= `Could not verify the full Etsy conversation for order #${thread.receipt}. The next sync will retry.`;
        }
        const buyers = new Set(thread.messages.filter((m) => m.sender === "buyer").map((m) => m.id));
        replies += report.recorded.filter((id) => buyers.has(id)).length;
      } catch (error) {
        failed ??= describe(error);
      }
    }
  } finally {
    // Opening a conversation cleared its unread mark, so the marks go back whatever failed.
    if (unread.length) restored = await restore(deps, tab, url, unread);
  }
  const result = { unread: unread.length, opened, replies, restored };
  return failed ? { ...result, error: failed } : result;
}

async function restore(deps: HourlyDeps, tab: number, url: string, opened: string[]): Promise<boolean> {
  await deps.store.set(RESTORE_IDS, opened);
  return Boolean((await visit(deps, tab, url + RESTORE_HASH, "restore"))?.ok);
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
