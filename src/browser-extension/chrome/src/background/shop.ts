// The shop a tab or a poll belongs to: an app and the Etsy pages it acts on, always together,
// with its own sends. A buyer simulator holds a copy of the real orders, so its app is only
// ever paired with its own pages, and an app that won't say which it is has no shop at all.
import type { AppClient, CapturedMessage } from "../api";
import { ETSY } from "../etsy/send";
import { simulatorApp } from "../simulator";
import type { OutboxDeps } from "./outbox";
import type { Store } from "./store";

export interface Shop {
  /** The app's address. */
  appUrl: string;
  app: AppClient;
  /** Etsy's origin, or the buyer simulator's, whose pages stand in for Etsy's. */
  etsy: string;
  /** The inbox page that lists every conversation. */
  inbox: string;
  /** The seller's own app, as set in the popup, rather than a simulator seen in a tab. */
  sellers: boolean;
  /** Its sends: its running one and its reload hold, apart from any other shop's. */
  outbox: OutboxDeps;
}

/** Chrome's side, which the service worker supplies. */
export interface ShopDeps {
  store: Store;
  now: () => number;
  /** The seller's app, as set in the popup. */
  appUrl(): Promise<string>;
  client(appUrl: string): AppClient;
  /** A send's background tab. */
  tabs: OutboxDeps["tabs"];
  /** Records what a send's tab read back, as any capture in `app` does. */
  capture(app: AppClient, receipt: number, messages: CapturedMessage[], conversation: string | null): Promise<unknown>;
}

/** Nothing may be done for this tab or app: which Etsy it acts on isn't certain. */
export class NoShop extends Error {}

/** The app a tab's page talks to, before asking it which it is: for links and the build check. */
export async function appUrlFor(deps: Pick<ShopDeps, "appUrl">, tabUrl: string | undefined): Promise<string> {
  return simulatorApp(tabUrl) ?? (await deps.appUrl());
}

/** The app at `appUrl`, paired with the pages it says are its own. */
async function shopAt(deps: ShopDeps, appUrl: string, sellers: boolean): Promise<Shop> {
  const { simulator } = await deps.client(appUrl).version();
  if (typeof simulator !== "boolean") throw new NoShop(`The app at ${appUrl} doesn't say whether it is a buyer simulator, so nothing is sent.`);
  return paired(deps, { appUrl, simulator, sellers });
}

/** Which pages an app goes with, as it said. */
interface Pairing {
  appUrl: string;
  simulator: boolean;
  sellers: boolean;
}

/** The tabs a shop opened to send in, by tab id, so a tab's report finds its shop again while
 * the app restarts. */
const SEND_TABS = "sendTabs";
const sendTabs = async (store: Store) => (await store.get<Record<string, Pairing>>(SEND_TABS)) ?? {};

function paired(deps: ShopDeps, pairing: Pairing): Shop {
  const { appUrl, simulator, sellers } = pairing;
  const app = deps.client(appUrl);
  const etsy = simulator ? new URL(appUrl).origin : ETSY;
  const inbox = simulator ? `${etsy}/messages` : `${ETSY}/messages/all`;
  const tabs: OutboxDeps["tabs"] = {
    async open(url) {
      const tab = await deps.tabs.open(url);
      await deps.store.set(SEND_TABS, { ...(await sendTabs(deps.store)), [tab]: pairing });
      return tab;
    },
    async close(tab) {
      const open = Object.entries(await sendTabs(deps.store)).filter(([id]) => id !== String(tab));
      await deps.store.set(SEND_TABS, Object.fromEntries(open));
      await deps.tabs.close(tab);
    },
  };
  const outbox: OutboxDeps = {
    app,
    store: deps.store,
    now: deps.now,
    tabs,
    capture: (receipt, messages, conversation) => deps.capture(app, receipt, messages, conversation),
    etsy,
  };
  return { appUrl, app, etsy, inbox, sellers, outbox };
}

/** The buyer simulator whose pages are at `origin`; only while its app says it is one. */
async function simulatorShop(deps: ShopDeps, origin: string, sellers: boolean): Promise<Shop> {
  const shop = await shopAt(deps, origin, sellers);
  if (shop.etsy !== origin) throw new NoShop(`The app at ${origin} serves a buyer simulator's pages but says it is the real shop.`);
  return shop;
}

/** The seller's app, as set in the popup, with Etsy's pages or, when it is a buyer simulator,
 * its own. */
export async function sellersShop(deps: ShopDeps): Promise<Shop> {
  return shopAt(deps, await deps.appUrl(), true);
}

/** The shop a tab's page belongs to: a simulator's page is its own app's; an Etsy page the
 * seller's app's, while that app says it is the real shop. */
export async function shopOfTab(deps: ShopDeps, tabUrl: string | undefined): Promise<Shop> {
  const simulator = simulatorApp(tabUrl);
  if (simulator) return simulatorShop(deps, simulator, false);
  const shop = await sellersShop(deps);
  if (shop.etsy !== ETSY) throw new NoShop("The app is a buyer simulator, so it does nothing on etsy.com.");
  return shop;
}

/** The shop that opened tab `tab` to send in, paired as it was then: nothing for a tab no shop
 * sends in, or one now on another shop's pages. */
export async function shopOfSendTab(deps: ShopDeps, tab: number | undefined, tabUrl: string | undefined): Promise<Shop> {
  const pairing = tab === undefined ? undefined : (await sendTabs(deps.store))[tab];
  if (!pairing) throw new NoShop("No shop sends in this tab.");
  const shop = paired(deps, pairing);
  if (shop.etsy !== (simulatorApp(tabUrl) ?? ETSY)) throw new NoShop("The tab left the pages its shop sends from.");
  return shop;
}

/** A buyer simulator whose page Chrome showed, and when. */
interface Seen {
  origin: string;
  at: number;
}

const SEEN = "simulatorSeen";
/** A simulator's page open in the last twelve hours: the minute poll also sends the messages
 * approved in its app. */
const SIMULATOR_FOR_MS = 12 * 3_600_000;

/** Notes a buyer simulator's page in a tab, for the minute poll. */
export async function noteTab(deps: Pick<ShopDeps, "store" | "now">, tabUrl: string | undefined): Promise<void> {
  const origin = simulatorApp(tabUrl);
  if (origin) await deps.store.set(SEEN, { origin, at: deps.now() } satisfies Seen);
}

/** The shops the minute poll sends for: the seller's app, then a buyer simulator whose page
 * Chrome showed lately. An app that doesn't answer, or won't say which it is, sends nothing. */
export async function polledShops(deps: ShopDeps): Promise<Shop[]> {
  const shops = [await sellersShop(deps).catch(() => null)];
  const seen = await deps.store.get<Seen>(SEEN);
  const sellersOrigin = new URL(await deps.appUrl()).origin;
  if (seen && deps.now() - seen.at < SIMULATOR_FOR_MS && seen.origin !== sellersOrigin) {
    shops.push(await simulatorShop(deps, seen.origin, false).catch(() => null));
  }
  return shops.filter((shop) => shop !== null);
}
