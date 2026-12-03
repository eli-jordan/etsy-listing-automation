// The service worker: the only part that talks to the app (ADR-0066). It wires Chrome's APIs
// to the logic in conversation.ts, updates.ts and hourly.ts, which the tests drive directly.
import {
  DEFAULT_APP_URL,
  NotCustomOrder,
  StaleExtension,
  appClient,
  type MessageKind,
} from "../api";
import type { Replies, Request, Status } from "../messages";
import { capture, rememberInsert } from "./conversation";
import { runHourly, type TabResults } from "./hourly";
import { chromeStore as store } from "./store";
import { checkForUpdate } from "./updates";

const LOADED = chrome.runtime.getManifest().version_name ?? "dev";
const VERSION_ALARM = "check-version"; // extension-updates.md: every five minutes
const HOURLY_ALARM = "hourly-check";
const ETSY_TABS = ["https://www.etsy.com/messages*", "https://www.etsy.com/your/orders/sold*"];
const HANDOFF_MS = 2 * 3_600_000;
const INSERT_MS = 60_000;
// Under Chrome's 30-second idle stop: a pending timer doesn't keep the worker alive, so a
// longer wait could die with the worker and leave the hourly tab open.
const TAB_STEP_MS = 25_000;

// The worker can be stopped mid-insert or mid-check, so these outlive it in storage.
const insertingUntil = async () => (await store.get<number>("insertingUntil")) ?? 0;
const hourlyTab = async () => (await store.get<number | null>("hourlyTab")) ?? null;

const appUrl = async () => (await store.get<string>("appUrl")) ?? DEFAULT_APP_URL;
const app = async () => appClient(await appUrl(), LOADED);

async function update() {
  return checkForUpdate({
    app: await app(),
    store,
    loaded: LOADED,
    now: Date.now,
    // After a beat, so the request that found the new build still gets its answer.
    reload: () => setTimeout(() => chrome.runtime.reload(), 500),
    busy: async () => Date.now() < (await insertingUntil()),
  });
}

function describe(error: unknown): string {
  if (error instanceof StaleExtension) {
    void update();
    return error.message;
  }
  if (error instanceof TypeError) return "The app isn't reachable. Is it running?";
  return error instanceof Error ? error.message : String(error);
}

async function handoffKind(receipt: number): Promise<MessageKind | undefined> {
  const handoff = await store.get<{ kind: MessageKind; at: number }>(`handoff:${receipt}`);
  return handoff && Date.now() - handoff.at < HANDOFF_MS ? handoff.kind : undefined;
}

function dataUrl(blob: Blob, bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `data:${blob.type || "image/png"};base64,${btoa(binary)}`;
}

// ---------------------------------------------------------------------------
// The hourly check's background tab reports through refreshResult.

const waiters = new Map<number, { kind: string; resolve: (data: unknown) => void }>();

function next<K extends keyof TabResults>(tab: number, kind: K): Promise<TabResults[K] | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      waiters.delete(tab);
      resolve(null);
    }, TAB_STEP_MS);
    waiters.set(tab, {
      kind,
      resolve: (data) => {
        clearTimeout(timer);
        waiters.delete(tab);
        resolve(data as TabResults[K]);
      },
    });
  });
}

async function hourly(force: boolean) {
  const client = await app();
  return runHourly(
    {
      store,
      now: Date.now,
      tabs: {
        open: async (url) => {
          const leftover = await hourlyTab(); // a check the stopped worker never finished
          if (leftover !== null) await chrome.tabs.remove(leftover).catch(() => {});
          const tab = await chrome.tabs.create({ url, active: false });
          if (tab.id === undefined) throw new Error("Chrome didn't open the inbox tab.");
          await store.set("hourlyTab", tab.id);
          return tab.id;
        },
        go: async (tab, url) => void (await chrome.tabs.update(tab, { url })),
        close: async (tab) => {
          await store.set("hourlyTab", null);
          await chrome.tabs.remove(tab);
        },
      },
      next,
      capture: (receipt, messages) => capture({ app: client, store }, receipt, messages),
      health: (report) => client.health(report),
      ready: () => client.version(),
    },
    { force },
  );
}

// ---------------------------------------------------------------------------
// Requests from the content script and the popup

async function status(): Promise<Status> {
  const [url, hourlyResult, alarm] = await Promise.all([
    appUrl(),
    store.get<Status["hourly"]>("lastHourly"),
    chrome.alarms.get(HOURLY_ALARM),
  ]);
  let detail: string | null = null;
  try {
    const { version } = await (await app()).version();
    if (version && version !== LOADED) detail = "Updating to the app's build";
  } catch (error) {
    detail = describe(error);
  }
  const connected = detail === null || detail.startsWith("Updating");
  return { build: LOADED, appUrl: url, connected, detail, hourly: hourlyResult ?? null, nextHourly: alarm?.scheduledTime ?? null };
}

type Handlers = { [K in Request["type"]]: (request: Extract<Request, { type: K }>, sender: chrome.runtime.MessageSender) => Promise<Replies[K]> };

const handlers: Handlers = {
  async order({ receipt }) {
    await update();
    const url = await appUrl();
    try {
      const order = await (await app()).order(receipt, await handoffKind(receipt));
      const updatedAt = (await store.get<number>("updatedAt")) ?? 0;
      return { ok: true, order, appUrl: url, updated: Date.now() - updatedAt < 2 * 60_000 };
    } catch (error) {
      return { ok: false, error: describe(error), notCustom: error instanceof NotCustomOrder, appUrl: url };
    }
  },
  async attachments({ receipt }) {
    try {
      const client = await app();
      const order = await client.order(receipt, await handoffKind(receipt));
      const files = await Promise.all(
        order.attachments.map(async ({ role, url }) => {
          const blob = await client.image(url);
          const ext = blob.type === "image/jpeg" ? "jpg" : "png";
          const name = `${role === "design" ? "proof" : "mockup"}-${receipt}.${ext}`;
          return { name, dataUrl: dataUrl(blob, new Uint8Array(await blob.arrayBuffer())) };
        }),
      );
      return { ok: true, files };
    } catch (error) {
      return { ok: false, error: describe(error) };
    }
  },
  async insertStarted() {
    await store.set("insertingUntil", Date.now() + INSERT_MS);
    return { ok: true };
  },
  async insertEnded({ receipt, kind, ok }) {
    await store.set("insertingUntil", 0);
    if (ok) await rememberInsert(store, receipt, kind);
    void update(); // a reload the insert held back
    return { ok: true };
  },
  async captured({ receipt, messages }) {
    try {
      await update();
      const report = await capture({ app: await app(), store }, receipt, messages);
      if (receipt !== null && report.sent.some((s) => s.kind !== null)) {
        await store.set(`handoff:${receipt}`, null);
      }
      return { ok: true, report };
    } catch (error) {
      return { ok: false, error: describe(error) };
    }
  },
  async handoff({ receipt, kind }) {
    await store.set(`handoff:${receipt}`, { kind, at: Date.now() });
    return { ok: true };
  },
  status,
  checkNow: () => hourly(true),
  async setAppUrl({ url }) {
    const typed = url.trim().replace(/\/+$/, "");
    const withScheme = typed && !/^https?:\/\//i.test(typed) ? `http://${typed}` : typed;
    await store.set("appUrl", withScheme || DEFAULT_APP_URL);
    return status();
  },
  async openApp({ path }) {
    await chrome.tabs.create({ url: (await appUrl()) + (path ?? "/orders") });
    return { ok: true };
  },
  async refreshResult(request, sender) {
    const waiter = sender.tab?.id === undefined ? undefined : waiters.get(sender.tab.id);
    if (waiter?.kind === request.kind) waiter.resolve(request.data);
    return { ok: true };
  },
};

chrome.runtime.onMessage.addListener((request: Request, sender, reply) => {
  const handler = handlers[request.type] as (r: Request, s: chrome.runtime.MessageSender) => Promise<unknown>;
  handler(request, sender).then(reply, (error: unknown) => reply({ ok: false, error: describe(error) }));
  return true;
});

// ---------------------------------------------------------------------------
// Alarms, installs and the seller's own Etsy tabs

async function ensureAlarms() {
  if (!(await chrome.alarms.get(VERSION_ALARM))) chrome.alarms.create(VERSION_ALARM, { periodInMinutes: 5 });
  if (!(await chrome.alarms.get(HOURLY_ALARM))) {
    chrome.alarms.create(HOURLY_ALARM, { periodInMinutes: 60, delayInMinutes: 1 });
  }
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === VERSION_ALARM) void update();
  if (alarm.name === HOURLY_ALARM) void hourly(false);
});

/** A reload cuts off the content script in open tabs; inject it again, and the panel says
 * "Updated" (extension-updates.md, *Open Etsy tabs*). */
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === "update") await store.set("updatedAt", Date.now());
  for (const tab of await chrome.tabs.query({ url: ETSY_TABS })) {
    if (tab.id === undefined) continue;
    chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] }).catch(() => {});
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (info.status !== "complete" || !tab.url?.startsWith("https://www.etsy.com/")) return;
  if (tabId !== (await hourlyTab())) await store.set("lastEtsySeen", Date.now());
});

void ensureAlarms();
void update();
