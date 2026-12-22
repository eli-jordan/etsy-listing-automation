// The service worker: the only part that talks to the app (ADR-0066). It wires Chrome's APIs
// to the logic in shop.ts, send-flow.ts, outbox.ts, updates.ts and hourly.ts, which the tests
// drive directly.
import { DEFAULT_APP_URL, NotCustomOrder, StaleExtension, appClient, type AppClient, type ExtensionOrder, type OutboxSend } from "../api";
import type { Replies, Request, Status } from "../messages";
import { runHourly, runSendWatch, type HourlyDeps, type TabResults } from "./hourly";
import { jobFor, outboxDone, outboxPressing, outboxRunning, startOutbox } from "./outbox";
import { sendFlow } from "./send-flow";
import { NoShop, appUrlFor, noteTab, polledShops, sellersShop, shopOfSendTab, shopOfTab, type Shop, type ShopDeps } from "./shop";
import { chromeStore as store } from "./store";
import { checkForUpdate } from "./updates";

const LOADED = chrome.runtime.getManifest().version_name ?? "dev";
const VERSION_ALARM = "check-version"; // extension-updates.md: every five minutes
const HOURLY_ALARM = "hourly-check";
const HOURLY_SCHEDULE = { periodInMinutes: 60, delayInMinutes: 1 };
// Asks the app every minute whether a send it couldn't see (a phone's) wants checking.
const SEND_WATCH_ALARM = "send-watch";
const ETSY_TABS = [
  "https://www.etsy.com/messages*",
  "https://www.etsy.com/your/orders/sold*",
  "http://localhost:*/messages*",
  "http://localhost:*/your/orders/sold*",
  "http://127.0.0.1:*/messages*",
  "http://127.0.0.1:*/your/orders/sold*",
  "http://localhost:*/simulator*",
  "http://127.0.0.1:*/simulator*",
];
// Under Chrome's 30-second idle stop: a pending timer doesn't keep the worker alive, so a
// longer wait could die with the worker and leave the hourly tab open.
const TAB_STEP_MS = 25_000;

// The worker can be stopped mid-check, so this outlives it in storage.
const hourlyTab = async () => (await store.get<number | null>("hourlyTab")) ?? null;

const appUrl = async () => (await store.get<string>("appUrl")) ?? DEFAULT_APP_URL;
type Sender = chrome.runtime.MessageSender | undefined;

const shops: ShopDeps = {
  store,
  now: Date.now,
  appUrl,
  client: (url) => appClient(url, LOADED),
  tabs: {
    open: async (url) => {
      const tab = await chrome.tabs.create({ url, active: false });
      if (tab.id === undefined) throw new Error("Chrome didn't open the tab.");
      return tab.id;
    },
    close: (tab) => chrome.tabs.remove(tab),
  },
  capture: (app, receipt, messages, conversation) => sendFlow({ app, store }).captured(receipt, messages, conversation),
};

/** The shop of the tab that asks. */
const shopOf = (sender: Sender) => shopOfTab(shops, sender?.tab?.url);
/** The shop whose send runs in the tab that asks. */
const sendingShop = (sender: Sender) => shopOfSendTab(shops, sender?.tab?.id, sender?.tab?.url);
const flow = (shop: Shop) => sendFlow({ app: shop.app, store });

/** ``sender``: a simulator page's tab checks the build its own app serves. */
async function update(sender?: Sender) {
  const client = appClient(await appUrlFor(shops, sender?.tab?.url), LOADED);
  return checkForUpdate({
    app: client,
    store,
    loaded: LOADED,
    now: Date.now,
    // After a beat, so the request that found the new build still gets its answer.
    reload: () => setTimeout(() => chrome.runtime.reload(), 500),
    busy: async () => (await sendFlow({ app: client, store }).inserting()) || (await outboxRunning(store, Date.now())),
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

/** The check's Chrome side, in the shop's app and on its pages. */
function checkDeps(shop: Shop): HourlyDeps {
  const sends = flow(shop);
  return {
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
    capture: (receipt, messages, conversation, historyComplete) =>
      sends.captured(receipt, messages, conversation, historyComplete),
    health: (report) => shop.app.health(report),
    ready: () => shop.app.version(),
    inbox: shop.inbox,
  };
}

async function hourly(shop: () => Promise<Shop>) {
  try {
    return await runHourly(checkDeps(await shop()));
  } catch (error) {
    const result = { at: Date.now(), error: describe(error) };
    await store.set("lastHourly", result);
    return result;
  }
}

async function startSending(shop: Shop, sends: OutboxSend[]) {
  await startOutbox(shop.outbox, sends).catch((error: unknown) => {
    console.warn("studio assist: an approved message didn't start", error);
  });
}

/** The shop's next approved message, as soon as one is done rather than at the next poll. */
async function sendNext(shop: Shop) {
  const watch = await shop.app.sendWatch();
  await startSending(shop, watch.outbox ?? []);
}

/** What the shop's app approved, then, in the seller's own, what it watches. */
async function poll(shop: Shop) {
  const watch = await shop.app.sendWatch();
  await startSending(shop, watch.outbox ?? []);
  if (shop.sellers) await runSendWatch(checkDeps(shop), watch);
}

async function sendWatch() {
  for (const shop of await polledShops(shops)) {
    await poll(shop).catch(() => {}); // the app is off or restarting: the next poll asks again
  }
}

/** The images that go with a message, as the content script attaches them. */
async function filesFor(client: AppClient, receipt: number, attachments: ExtensionOrder["attachments"]) {
  return Promise.all(
    attachments.map(async ({ role, url }) => {
      const blob = await client.image(url);
      const ext = blob.type === "image/jpeg" ? "jpg" : "png";
      const name = `${role === "design" ? "proof" : "mockup"}-${receipt}.${ext}`;
      return { name, dataUrl: dataUrl(blob, new Uint8Array(await blob.arrayBuffer())) };
    }),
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
    const client = appClient(url, LOADED);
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
  async order({ receipt }, sender) {
    await update(sender);
    const url = await appUrlFor(shops, sender.tab?.url);
    try {
      const shop = await shopOf(sender);
      const order = await shop.app.order(receipt, await flow(shop).kindFor(receipt));
      const updatedAt = (await store.get<number>("updatedAt")) ?? 0;
      return { ok: true, order, appUrl: url, updated: Date.now() - updatedAt < 2 * 60_000 };
    } catch (error) {
      return { ok: false, error: describe(error), notCustom: error instanceof NotCustomOrder, appUrl: url };
    }
  },
  async attachments({ receipt }, sender) {
    try {
      const shop = await shopOf(sender);
      const order = await shop.app.order(receipt, await flow(shop).kindFor(receipt));
      return { ok: true, files: await filesFor(shop.app, receipt, order.attachments) };
    } catch (error) {
      return { ok: false, error: describe(error) };
    }
  },
  async captured({ receipt, messages, conversation }, sender) {
    try {
      await update(sender);
      return { ok: true, report: await flow(await shopOf(sender)).captured(receipt, messages, conversation) };
    } catch (error) {
      return { ok: false, error: describe(error) };
    }
  },
  handoff: async ({ receipt, kind }, sender) => done(flow(await shopOf(sender)).handedOff(receipt, kind)),
  async insertStarted({ receipt, messages }, sender) {
    try {
      return { ok: true, report: await flow(await shopOf(sender)).insertStarted(receipt, messages) };
    } catch (error) {
      return { ok: false, error: describe(error) };
    }
  },
  async insertEnded({ receipt, kind, ok }, sender) {
    await flow(await shopOf(sender)).insertEnded(receipt, kind, ok);
    void update(sender); // a reload the insert held back
    return OK;
  },
  async shipByNote({ receipt, to }, sender) {
    try {
      await update(sender);
      return { ok: true, note: (await (await shopOf(sender)).app.shipByNote(receipt, to)).note };
    } catch (error) {
      return { ok: false, error: describe(error) };
    }
  },
  async shipByMoved({ receipt, to }, sender) {
    try {
      await (await shopOf(sender)).app.shipByMoved(receipt, to);
      return OK;
    } catch (error) {
      return { ok: false, error: describe(error) };
    }
  },
  undone: async ({ receipt }, sender) => done(flow(await shopOf(sender)).undone(receipt)),
  status,
  checkNow: (_request, sender) => hourly(() => shopOf(sender)),
  async setAppUrl({ url }) {
    const typed = url.trim().replace(/\/+$/, "");
    const withScheme = typed && !/^https?:\/\//i.test(typed) ? `http://${typed}` : typed;
    await store.set("appUrl", withScheme || DEFAULT_APP_URL);
    return status();
  },
  async openApp({ path }, sender) {
    await chrome.tabs.create({ url: (await appUrlFor(shops, sender.tab?.url)) + (path ?? "/orders") });
    return OK;
  },
  async outboxJob(_request, sender) {
    try {
      const shop = await sendingShop(sender);
      const job = await jobFor(shop.outbox, sender.tab?.id);
      if (!job) return { ok: true, job: null };
      const files = await filesFor(shop.app, job.send.receipt, job.send.attachments);
      return { ok: true, job: { ...job, files } };
    } catch (error) {
      if (error instanceof NoShop) return { ok: true, job: null };
      return { ok: false, error: describe(error) };
    }
  },
  async outboxPressing({ claim }, sender) {
    return { ok: await outboxPressing((await sendingShop(sender)).outbox, sender.tab?.id, claim) };
  },
  async outboxDone({ outcome, conversation }, sender) {
    const shop = await sendingShop(sender);
    await outboxDone(shop.outbox, sender.tab?.id, outcome, conversation);
    // A reload the send held back comes before the next send.
    void update(sender).then((found) => (found === "reloading" ? undefined : sendNext(shop))).catch(() => {});
    return OK;
  },
  async refreshResult(request, sender) {
    const waiter = sender.tab?.id === undefined ? undefined : waiters.get(sender.tab.id);
    if (waiter?.kind === request.kind) waiter.resolve(request.data);
    return OK;
  },
};

chrome.runtime.onMessage.addListener((request: Request, sender, reply) => {
  void noteTab(shops, sender.tab?.url);
  const handler = handlers[request.type] as (r: Request, s: chrome.runtime.MessageSender) => Promise<unknown>;
  handler(request, sender).then(reply, (error: unknown) => reply({ ok: false, error: describe(error) }));
  return true;
});

// ---------------------------------------------------------------------------
// Alarms, installs and the seller's own Etsy tabs

async function ensureAlarms() {
  if (!(await chrome.alarms.get(VERSION_ALARM))) chrome.alarms.create(VERSION_ALARM, { periodInMinutes: 5 });
  if (!(await chrome.alarms.get(HOURLY_ALARM))) {
    chrome.alarms.create(HOURLY_ALARM, HOURLY_SCHEDULE);
  }
  if (!(await chrome.alarms.get(SEND_WATCH_ALARM))) {
    chrome.alarms.create(SEND_WATCH_ALARM, { periodInMinutes: 1 });
  }
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === VERSION_ALARM) void update();
  if (alarm.name === HOURLY_ALARM) void hourly(() => sellersShop(shops));
  if (alarm.name === SEND_WATCH_ALARM) void sendWatch().catch(() => {});
});

/** A reload cuts off the content script in open tabs; inject it again, and the panel says
 * "Updated" (extension-updates.md, *Open Etsy tabs*). */
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === "update") {
    await store.set("updatedAt", Date.now());
    await chrome.alarms.create(HOURLY_ALARM, HOURLY_SCHEDULE);
  }
  for (const tab of await chrome.tabs.query({ url: ETSY_TABS })) {
    if (tab.id === undefined) continue;
    chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] }).catch(() => {});
  }
});

void ensureAlarms();
void update();
