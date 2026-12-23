// The content script, on Etsy Messages and on the order page the app's send buttons open.
// Etsy Messages is a single-page app, so it follows the URL. In the seller's tabs it shows the
// assist in the reply box; in the hourly check's background tab it reports each page to the
// service worker; in a send's background tab it sends the message the seller approved.
import { createRoot, type Root } from "react-dom/client";
import { restoreIds } from "../background/hourly";
import { chromeStore } from "../background/store";
import {
  inboxLoaded,
  listInbox,
  markUnread,
  nextInboxPage,
  outboxReceipt,
  placeFloating,
  placeInReplyBox,
  readOrderHistory,
  readThread,
  receiptOnPage,
  replyBox,
  route,
  threadLoaded,
  waitFor,
  type Route,
} from "../etsy/page";
import type { HourlyResult } from "../background/hourly";
import { addFaces } from "../faces";
import { ask } from "../messages";
import css from "../panel.css?inline";
import { CHECKED_EVENT, CHECK_NOW_EVENT, isSimulatorPage, simulatorApp } from "../simulator";
import { Assist } from "./Assist";
import { recordDrawerSends } from "../etsy/first-send-recorder";
import { runOutboxJob } from "./outbox";
import { ShipByNotice } from "./ShipByNotice";

const HOST_ID = "studio-assist";
const CHIP_ID = "studio-assist-chip";
let root: Root | null = null;
/** The tray (or the floating panel) and, in Etsy's reply box, the chip: each in a shadow
 * root of its own, so Etsy's CSS can't reach them and theirs can't reach Etsy's page. */
let host: HTMLElement | null = null;
let chipHost: HTMLElement | null = null;
let hasFaces = false;

function shadowHost(id: string): [HTMLElement, HTMLElement] {
  if (!hasFaces) addFaces(document.fonts);
  hasFaces = true;
  const el = document.createElement(id === CHIP_ID ? "span" : "div");
  el.id = id;
  const shadow = el.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = css;
  const container = document.createElement(id === CHIP_ID ? "span" : "div");
  shadow.append(style, container);
  return [el, container];
}

function place() {
  if (!host) return;
  if (chipHost) placeInReplyBox(document, host, chipHost);
  else placeFloating(document, host);
}

async function mount(receipt: number) {
  // Etsy renders the reply box after the thread; without one it knows, the panel floats.
  const href = location.href;
  const known = await waitFor(() => replyBox(document), { timeoutMs: 8000 });
  if (location.href !== href || host) return; // the seller moved on, or it's mounted already
  let container: HTMLElement;
  [host, container] = shadowHost(HOST_ID);
  let chipRoot: HTMLElement | null = null;
  if (known) [chipHost, chipRoot] = shadowHost(CHIP_ID);
  place();
  root = createRoot(container);
  root.render(<Assist receipt={receipt} chipRoot={chipRoot} />);
}

/** The order whose ship-by dialog is being filled: Etsy rewrites the page's address while it
 * opens the order, and that must not start it again. */
let extending: number | null = null;

/** Drops the hand-off from the address, so a reload doesn't fill the dialog again. */
function clearHash() {
  history.replaceState(history.state, "", location.pathname + location.search);
}

function onOrder(receipt: number): boolean {
  const r = route(new URL(location.href));
  return Boolean(chrome.runtime?.id) && r.page === "order" && r.receipt === receipt;
}

function extendShipBy(receipt: number, to: number) {
  extending = receipt;
  let container: HTMLElement;
  [host, container] = shadowHost(HOST_ID);
  place();
  root = createRoot(container);
  root.render(
    <ShipByNotice receipt={receipt} to={to} stillHere={() => onOrder(receipt)} onFilled={clearHash} />,
  );
}

function unmount() {
  root?.unmount();
  root = null;
  host = null;
  chipHost = null;
  extending = null;
  // Also what the build before a reload left behind.
  for (const id of [HOST_ID, CHIP_ID]) document.getElementById(id)?.remove();
}

let recording = false;

async function show(r: Route) {
  if (r.page === "order" && !recording) {
    recording = true;
    recordDrawerSends(document);
  }
  if (outboxReceipt(new URL(location.href), sessionStorage) !== null) {
    await runOutboxJob();
  } else if (r.page === "order" && r.shipBy) {
    extendShipBy(r.receipt, r.shipBy);
  } else if (r.page === "order" && r.handoff) {
    await ask({ type: "handoff", receipt: r.receipt, kind: r.handoff });
  } else if (r.page === "conversation") {
    const href = location.href;
    const receipt = await waitFor(() => receiptOnPage(document), { timeoutMs: 10000 });
    if (r.mode === "refresh") {
      await threadLoaded(document, { timeoutMs: 4000 });
      const now = new Date();
      const history = receipt ? await readOrderHistory(document, now) : { messages: readThread(document, now) ?? [] };
      await ask({ type: "refreshResult", kind: "thread", data: { receipt, ...history } });
    } else if (receipt) {
      if (r.handoff?.receipt === receipt) {
        await ask({ type: "handoff", receipt, kind: r.handoff.kind });
      }
      if (location.href === href) await mount(receipt);
    }
  } else if (r.page === "inbox" && r.mode === "refresh") {
    await inboxLoaded(document);
    await ask({
      type: "refreshResult",
      kind: "inbox",
      data: { rows: listInbox(document), nextPage: nextInboxPage(document, new URL(location.href)) },
    });
  } else if (r.page === "inbox" && r.mode === "restore") {
    const data = await markUnread(document, await restoreIds(chromeStore));
    await ask({ type: "refreshResult", kind: "restore", data });
  }
}

let shownFor = "";
let timer: ReturnType<typeof setInterval> | undefined;

function follow() {
  // After a reload this copy is cut off from the extension; the new one takes over.
  if (!chrome.runtime?.id) return clearInterval(timer);
  if ((host && !host.isConnected) || (chipHost && !chipHost.isConnected)) place(); // Etsy re-rendered the box
  if (location.href === shownFor) return;
  shownFor = location.href;
  if (extending !== null && onOrder(extending)) return;
  unmount();
  void show(route(new URL(location.href)));
}

function hourlySummary(result: HourlyResult): string {
  if (result.error) return `The hourly check failed: ${result.error}`;
  if (result.skipped) return `The hourly check was skipped: ${result.skipped}.`;
  const restored = result.restored ? ", and their unread marks are back" : "";
  return `Hourly check: ${result.unread ?? 0} unread, ${result.replies ?? 0} new buyer messages captured${restored}.`;
}

/** The simulator's "Run hourly check now": the check runs against this simulator's inbox. */
function listenForCheckNow() {
  window.addEventListener(CHECK_NOW_EVENT, () => {
    if (!chrome.runtime?.id) return;
    void ask({ type: "checkNow" }).then((result) => {
      const detail = { text: hourlySummary(result), error: Boolean(result.error) };
      window.dispatchEvent(new CustomEvent(CHECKED_EVENT, { detail }));
    });
  });
}

// A localhost page is the extension's only when it is a buyer simulator's.
if (!simulatorApp(location.href) || isSimulatorPage(document)) {
  if (simulatorApp(location.href)) listenForCheckNow();
  timer = setInterval(follow, 1000);
  follow();
}
