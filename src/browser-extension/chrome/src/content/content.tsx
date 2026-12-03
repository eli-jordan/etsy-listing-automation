// The content script, on Etsy Messages and on the order page the app's send buttons open.
// Etsy Messages is a single-page app, so it follows the URL. In the seller's tabs it shows the
// panel; in the hourly check's background tab it reports each page to the service worker.
import { createRoot, type Root } from "react-dom/client";
import {
  listInbox,
  markUnread,
  placePanel,
  readThread,
  receiptOnPage,
  route,
  waitFor,
  type Route,
} from "../etsy/page";
import { SEL } from "../etsy/selectors";
import { ask } from "../messages";
import css from "../panel.css?inline";
import { Panel } from "./Panel";

const HOST_ID = "studio-assist";
let root: Root | null = null;
let host: HTMLElement | null = null;

function mount(receipt: number) {
  host = document.createElement("div");
  host.id = HOST_ID;
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = css;
  const container = document.createElement("div");
  shadow.append(style, container);
  const place = placePanel(document, host);
  root = createRoot(container);
  root.render(<Panel receipt={receipt} docked={place === "docked"} />);
}

function unmount() {
  root?.unmount();
  root = null;
  host = null;
  document.getElementById(HOST_ID)?.remove(); // also a panel left by the build before a reload
}

async function show(r: Route) {
  if (r.page === "order" && r.handoff) {
    await ask({ type: "handoff", receipt: r.receipt, kind: r.handoff });
  } else if (r.page === "conversation") {
    const receipt = await waitFor(() => receiptOnPage(document), { timeoutMs: 10000 });
    if (r.mode === "refresh") {
      await waitFor(() => document.querySelector(SEL.messageList));
      const messages = readThread(document, new Date()) ?? [];
      await ask({ type: "refreshResult", kind: "thread", data: { receipt, messages } });
    } else if (receipt) {
      mount(receipt);
    }
  } else if (r.page === "inbox" && r.mode === "refresh") {
    await waitFor(() => document.querySelector(SEL.inboxRow), { timeoutMs: 10000 });
    await ask({ type: "refreshResult", kind: "inbox", data: { rows: listInbox(document) } });
  } else if (r.page === "inbox" && r.mode === "restore") {
    const { restoreIds = [] } = await chrome.storage.local.get("restoreIds");
    const data = await markUnread(document, restoreIds as string[]);
    await ask({ type: "refreshResult", kind: "restore", data });
  }
}

let shownFor = "";
const timer = setInterval(follow, 1000);

function follow() {
  // After a reload this copy is cut off from the extension; the new one takes over.
  if (!chrome.runtime?.id) return clearInterval(timer);
  if (host && !host.isConnected) placePanel(document, host); // Etsy re-rendered the sidebar
  if (location.href === shownFor) return;
  shownFor = location.href;
  unmount();
  void show(route(new URL(location.href)));
}

follow();
