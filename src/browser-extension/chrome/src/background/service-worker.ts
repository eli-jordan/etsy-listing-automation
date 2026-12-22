// The service worker: the only part that talks to the app (ADR-0066). It wires Chrome's APIs
// to the logic in send-flow.ts, updates.ts and hourly.ts, which the tests drive directly.
import { DEFAULT_APP_URL, NotCustomOrder, StaleExtension, appClient, type AppClient, type ExtensionOrder, type OutboxSend } from "../api";
import type { Replies, Request, Status } from "../messages";
import { runHourly, runSendWatch, type HourlyDeps, type TabResults } from "./hourly";
import { jobFor, outboxDone, outboxPressing, outboxRunning, startOutbox, type OutboxDeps } from "./outbox";
import { sendFlow } from "./send-flow";
import { chromeStore as store } from "./store";
import { ownSimulator, recentSimulator, simulatorApp, type SeenSimulator } from "../simulator";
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
/** The seller's app, except for a tab on a buyer simulator's page: that simulator's app. */
const appFor = async (sender?: Sender) => simulatorApp(sender?.tab?.url) ?? (await appUrl());
const app = async (sender?: Sender) => appClient(await appFor(sender), LOADED);
const flow = async (sender?: Sender) => sendFlow({ app: await app(sender), store });

/** ``sender``: a simulator page's tab checks the build its own app serves. */
async function update(sender?: Sender) {
  const client = await app(sender);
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

/** The check's Chrome side, against the seller's app or a buyer simulator's. */
function checkDeps(client: AppClient, simulator: string | null): HourlyDeps {
  const sends = sendFlow({ app: client, store });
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
    health: (report) => client.health(report),
    ready: () => client.version(),
    ...(simulator ? { inboxUrl: `${simulator}/messages` } : {}),
  };
}

/** The app's own pages when it is a buyer simulator, else null for Etsy's. */
const etsyOf = async (client: AppClient) => ownSimulator(client, await appUrl());

/** ``simulator``: run against a buyer simulator's inbox and app instead of Etsy's. */
async function hourly(simulator: string | null = null) {
  const client = simulator ? appClient(simulator, LOADED) : await app();
  try {
    return await runHourly(checkDeps(client, simulator ?? (await etsyOf(client))));
  } catch (error) {
    const result = { at: Date.now(), error: describe(error) };
    await store.set("lastHourly", result);
    return result;
  }
}

/** A send's background tab: opened and closed by background/outbox.ts. `simulator`: the send
 * goes through a buyer simulator's pages instead of Etsy's. */
function outboxDeps(client: AppClient, simulator: string | null = null): OutboxDeps {
  const sends = sendFlow({ app: client, store });
  return {
    app: client,
    store,
    now: Date.now,
    tabs: {
      open: async (url) => {
        const tab = await chrome.tabs.create({ url, active: false });
        if (tab.id === undefined) throw new Error("Chrome didn't open the tab.");
        return tab.id;
      },
      close: (tab) => chrome.tabs.remove(tab),
    },
    capture: (receipt, messages, conversation) => sends.captured(receipt, messages, conversation),
    ...(simulator && { etsyUrl: simulator }),
  };
}

const SIMULATOR_SEEN = "simulatorSeen";

async function startSending(client: AppClient, sends: OutboxSend[], simulator: string | null = null) {
  await startOutbox(outboxDeps(client, simulator), sends).catch((error: unknown) => {
    console.warn("studio assist: an approved message didn't start", error);
  });
}

/** The next approved message as soon as one is done, not at the next poll. */
async function sendNext(client: AppClient, simulator: string | null) {
  const watch = await client.sendWatch();
  await startSending(client, watch.outbox ?? [], simulator ?? (await etsyOf(client)));
}

/** The seller's app: what it approved, then what it watches. */
async function watchApp() {
  const client = await app();
  const watch = await client.sendWatch();
  const own = await etsyOf(client);
  await startSending(client, watch.outbox ?? [], own);
  await runSendWatch(checkDeps(client, own), watch);
}

async function sendWatch() {
  await watchApp().catch(() => {}); // the app is off or restarting: the next poll asks again
  const seen = await store.get<SeenSimulator>(SIMULATOR_SEEN);
  const simulator = recentSimulator(seen ?? null, Date.now(), await appUrl());
  if (!simulator) return;
  const simulated = appClient(simulator, LOADED);
  const asked = await simulated.sendWatch().catch(() => null);
  if (asked) await startSending(simulated, asked.outbox ?? [], simulator);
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
  async order({ receipt }, sender) {
    await update(sender);
    const url = await appFor(sender);
    try {
      const order = await (await app(sender)).order(receipt, await (await flow(sender)).kindFor(receipt));
      const updatedAt = (await store.get<number>("updatedAt")) ?? 0;
      return { ok: true, order, appUrl: url, updated: Date.now() - updatedAt < 2 * 60_000 };
    } catch (error) {
      return { ok: false, error: describe(error), notCustom: error instanceof NotCustomOrder, appUrl: url };
    }
  },
  async attachments({ receipt }, sender) {
    try {
      const client = await app(sender);
      const order = await client.order(receipt, await (await flow(sender)).kindFor(receipt));
      return { ok: true, files: await filesFor(client, receipt, order.attachments) };
    } catch (error) {
      return { ok: false, error: describe(error) };
    }
  },
  async captured({ receipt, messages, conversation }, sender) {
    try {
      await update(sender);
      return { ok: true, report: await (await flow(sender)).captured(receipt, messages, conversation) };
    } catch (error) {
      return { ok: false, error: describe(error) };
    }
  },
  handoff: async ({ receipt, kind }, sender) => done((await flow(sender)).handedOff(receipt, kind)),
  async insertStarted({ receipt, messages }, sender) {
    try {
      return { ok: true, report: await (await flow(sender)).insertStarted(receipt, messages) };
    } catch (error) {
      return { ok: false, error: describe(error) };
    }
  },
  async insertEnded({ receipt, kind, ok }, sender) {
    await (await flow(sender)).insertEnded(receipt, kind, ok);
    void update(sender); // a reload the insert held back
    return OK;
  },
  async shipByNote({ receipt, to }, sender) {
    try {
      await update(sender);
      return { ok: true, note: (await (await app(sender)).shipByNote(receipt, to)).note };
    } catch (error) {
      return { ok: false, error: describe(error) };
    }
  },
  async shipByMoved({ receipt, to }, sender) {
    try {
      await (await app(sender)).shipByMoved(receipt, to);
      return OK;
    } catch (error) {
      return { ok: false, error: describe(error) };
    }
  },
  undone: async ({ receipt }, sender) => done((await flow(sender)).undone(receipt)),
  status,
  checkNow: (_request, sender) => hourly(simulatorApp(sender.tab?.url)),
  async setAppUrl({ url }) {
    const typed = url.trim().replace(/\/+$/, "");
    const withScheme = typed && !/^https?:\/\//i.test(typed) ? `http://${typed}` : typed;
    await store.set("appUrl", withScheme || DEFAULT_APP_URL);
    return status();
  },
  async openApp({ path }, sender) {
    await chrome.tabs.create({ url: (await appFor(sender)) + (path ?? "/orders") });
    return OK;
  },
  async outboxJob(_request, sender) {
    try {
      const simulator = simulatorApp(sender.tab?.url);
      const job = await jobFor({ store, now: Date.now, ...(simulator && { etsyUrl: simulator }) }, sender.tab?.id);
      if (!job) return { ok: true, job: null };
      const files = await filesFor(await app(sender), job.send.receipt, job.send.attachments);
      return { ok: true, job: { ...job, files } };
    } catch (error) {
      return { ok: false, error: describe(error) };
    }
  },
  async outboxPressing({ claim }, sender) {
    const simulator = simulatorApp(sender.tab?.url);
    const taskDeps = { store, now: Date.now, ...(simulator && { etsyUrl: simulator }) };
    return { ok: await outboxPressing(taskDeps, sender.tab?.id, claim) };
  },
  async outboxDone({ outcome, conversation }, sender) {
    const client = await app(sender);
    const simulator = simulatorApp(sender.tab?.url);
    await outboxDone(outboxDeps(client, simulator), sender.tab?.id, outcome, conversation);
    // A reload the send held back comes before the next send.
    void update(sender).then((found) => (found === "reloading" ? undefined : sendNext(client, simulator))).catch(() => {});
    return OK;
  },
  async refreshResult(request, sender) {
    const waiter = sender.tab?.id === undefined ? undefined : waiters.get(sender.tab.id);
    if (waiter?.kind === request.kind) waiter.resolve(request.data);
    return OK;
  },
};

chrome.runtime.onMessage.addListener((request: Request, sender, reply) => {
  const simulator = simulatorApp(sender.tab?.url);
  if (simulator) void store.set(SIMULATOR_SEEN, { origin: simulator, at: Date.now() });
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
  if (alarm.name === HOURLY_ALARM) void hourly();
  if (alarm.name === SEND_WATCH_ALARM) void sendWatch();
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
