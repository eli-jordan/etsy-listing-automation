// The service worker: the only part that talks to the app (ADR-0066). It wires Chrome's APIs
// to the logic in send-flow.ts, updates.ts and hourly.ts, which the tests drive directly.
import { DEFAULT_APP_URL, NotCustomOrder, StaleExtension, appClient } from "../api";
import type { Replies, Request, Status } from "../messages";
import { runHourly, type TabResults } from "./hourly";
import { sendFlow } from "./send-flow";
import { chromeStore as store } from "./store";
import { checkForUpdate } from "./updates";

const LOADED = chrome.runtime.getManifest().version_name ?? "dev";
const VERSION_ALARM = "check-version"; // extension-updates.md: every five minutes
const HOURLY_ALARM = "hourly-check";
const ETSY_TABS = ["https://www.etsy.com/messages*", "https://www.etsy.com/your/orders/sold*"];
// Under Chrome's 30-second idle stop: a pending timer doesn't keep the worker alive, so a
// longer wait could die with the worker and leave the hourly tab open.
const TAB_STEP_MS = 25_000;

// The worker can be stopped mid-check, so this outlives it in storage.
const hourlyTab = async () => (await store.get<number | null>("hourlyTab")) ?? null;

const appUrl = async () => (await store.get<string>("appUrl")) ?? DEFAULT_APP_URL;
const app = async () => appClient(await appUrl(), LOADED);
const flow = async () => sendFlow({ app: await app(), store });

async function update() {
  const client = await app();
  return checkForUpdate({
    app: client,
    store,
    loaded: LOADED,
    now: Date.now,
    // After a beat, so the request that found the new build still gets its answer.
    reload: () => setTimeout(() => chrome.runtime.reload(), 500),
    busy: () => sendFlow({ app: client, store }).inserting(),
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
  const sends = sendFlow({ app: client, store });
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
      capture: (receipt, messages) => sends.captured(receipt, messages),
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
  let needsYou: Status["needsYou"] = null;
  try {
    const client = await app();
    const { version } = await client.version();
    if (version && version !== LOADED) detail = "Updating to the app's build";
    else needsYou = (await client.needsYou().catch(() => null))?.orders ?? null;
  } catch (error) {
    detail = describe(error);
  }
  const connected = detail === null || detail.startsWith("Updating");
  const nextHourly = alarm?.scheduledTime ?? null;
  return { build: LOADED, appUrl: url, connected, detail, hourly: hourlyResult ?? null, nextHourly, needsYou };
}

const OK = { ok: true } as const;
const done = (step: Promise<void>) => step.then(() => OK);

type Handlers = { [K in Request["type"]]: (request: Extract<Request, { type: K }>, sender: chrome.runtime.MessageSender) => Promise<Replies[K]> };

const handlers: Handlers = {
  async order({ receipt }) {
    await update();
    const url = await appUrl();
    try {
      const order = await (await app()).order(receipt, await (await flow()).kindFor(receipt));
      const updatedAt = (await store.get<number>("updatedAt")) ?? 0;
      return { ok: true, order, appUrl: url, updated: Date.now() - updatedAt < 2 * 60_000 };
    } catch (error) {
      return { ok: false, error: describe(error), notCustom: error instanceof NotCustomOrder, appUrl: url };
    }
  },
  async attachments({ receipt }) {
    try {
      const client = await app();
      const order = await client.order(receipt, await (await flow()).kindFor(receipt));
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
  async captured({ receipt, messages }) {
    try {
      await update();
      return { ok: true, report: await (await flow()).captured(receipt, messages) };
    } catch (error) {
      return { ok: false, error: describe(error) };
    }
  },
  handoff: async ({ receipt, kind }) => done((await flow()).handedOff(receipt, kind)),
  async insertStarted({ receipt, messages }) {
    try {
      return { ok: true, report: await (await flow()).insertStarted(receipt, messages) };
    } catch (error) {
      return { ok: false, error: describe(error) };
    }
  },
  async insertEnded({ receipt, kind, ok }) {
    await (await flow()).insertEnded(receipt, kind, ok);
    void update(); // a reload the insert held back
    return OK;
  },
  undone: async ({ receipt }) => done((await flow()).undone(receipt)),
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
    return OK;
  },
  async refreshResult(request, sender) {
    const waiter = sender.tab?.id === undefined ? undefined : waiters.get(sender.tab.id);
    if (waiter?.kind === request.kind) waiter.resolve(request.data);
    return OK;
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
