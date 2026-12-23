// Records, structure only, what Etsy's order page does once Send is pressed in an order drawer's
// reply box, whoever presses it: the seller by hand, or the extension's own first-message send.
// Nobody has watched it yet (2026-12-23), and the drawer send's read-back and its move to the new
// conversation wait on it. No words are kept: only whether the box, the drawer's latest message
// and the conversation link are there, and whether that message has the words that were sent.
// The recordings sit in etsy.com's localStorage under RECORDING_KEY, for DevTools to read.
import { composeBox, sameMessage, sendButton } from "./page";
import { SEL } from "./selectors";

export const RECORDING_KEY = "studio-assist-drawer-sends";
const KEEP = 5;
const WATCH_MS = 30_000;
const SAMPLES_MS = [0, 50, 100, 250, 500, 1000, 2000, 3000, 5000, 10_000, 20_000, WATCH_MS];

export interface Snapshot {
  ms: number;
  path: string;
  box: boolean;
  boxEmpty: boolean | null;
  sendDisabled: boolean | null;
  notes: number;
  notesWithTheWords: number;
  conversationLink: boolean;
  messageBuyer: boolean;
  alerts: string[];
}

export interface Recording {
  at: string;
  /** No conversation link anywhere on the page when Send was pressed: a first message. */
  first: boolean;
  /** Press to change: what Etsy showed, each time it changed. */
  snapshots: Snapshot[];
  /** Requests the page made after the press, digits masked: their start and end. */
  requests: { name: string; type: string; startMs: number; endMs: number }[];
}

const digitsMasked = (url: string) => {
  try {
    const { pathname } = new URL(url);
    return pathname.replace(/\d{3,}/g, "#");
  } catch {
    return "?";
  }
};

export function snapshot(doc: Document, words: string, ms: number): Snapshot {
  const box = composeBox(doc);
  const send = box && sendButton(box);
  const notes = [...doc.querySelectorAll<HTMLElement>(SEL.drawerMessage)];
  return {
    ms,
    path: doc.location?.pathname ?? "",
    box: Boolean(box),
    boxEmpty: box ? !box.value.trim() : null,
    sendDisabled: send ? (send as HTMLButtonElement).disabled || send.classList.contains("is-disabled") : null,
    notes: notes.length,
    notesWithTheWords: notes.filter((note) => sameMessage(note.innerText ?? note.textContent ?? "", words)).length,
    conversationLink: Boolean(doc.querySelector(SEL.drawerConversation)),
    messageBuyer: [...doc.querySelectorAll("button")].some((b) => SEL.messageBuyer.test(b.textContent?.trim() ?? "")),
    alerts: [...doc.querySelectorAll('[role="alert"]')].map((a) => (a.textContent ?? "").trim().slice(0, 120)).filter(Boolean),
  };
}

const changed = (a: Snapshot, b: Snapshot) => JSON.stringify({ ...a, ms: 0 }) !== JSON.stringify({ ...b, ms: 0 });

/** Watches the page for presses of Send in a drawer's reply box; returns the stop. */
export function recordDrawerSends(doc: Document, storage: Pick<Storage, "getItem" | "setItem"> = localStorage): () => void {
  const view = doc.defaultView;
  const onClick = (event: Event) => {
    const button = (event.target as HTMLElement | null)?.closest?.("button");
    if (!button || !/^send$/i.test(button.textContent?.trim() ?? "")) return;
    const box = composeBox(doc);
    if (!box || sendButton(box) !== button || doc.location?.pathname.startsWith("/messages")) return;
    record(doc, view, storage, box.value);
  };
  doc.addEventListener("click", onClick, true);
  return () => doc.removeEventListener("click", onClick, true);
}

function record(doc: Document, view: Window | null, storage: Pick<Storage, "getItem" | "setItem">, words: string) {
  const start = view?.performance.now() ?? 0;
  const recording: Recording = {
    at: new Date().toISOString(),
    first: !doc.querySelector(SEL.drawerConversation),
    snapshots: [snapshot(doc, words, 0)],
    requests: [],
  };
  let earlier: Recording[] = [];
  try {
    earlier = JSON.parse(storage.getItem(RECORDING_KEY) ?? "[]") as Recording[];
  } catch {
    // Not ours, or cut short: start again.
  }
  const kept = [...earlier.slice(-(KEEP - 1)), recording];
  const save = () => storage.setItem(RECORDING_KEY, JSON.stringify(kept));
  let pending = false;
  const soon = () => {
    if (pending) return;
    pending = true;
    setTimeout(() => {
      pending = false;
      look();
    }, 50);
  };
  const look = () => {
    const ms = Math.round((view?.performance.now() ?? 0) - start);
    const next = snapshot(doc, words, ms);
    const last = recording.snapshots.at(-1);
    if (!last || changed(last, next)) recording.snapshots.push(next);
    recording.requests = (view?.performance.getEntriesByType("resource") ?? [])
      .filter((e) => e.startTime >= start - 50 && /fetch|xmlhttprequest|beacon/.test((e as PerformanceResourceTiming).initiatorType))
      .map((e) => ({
        name: digitsMasked(e.name),
        type: (e as PerformanceResourceTiming).initiatorType,
        startMs: Math.round(e.startTime - start),
        endMs: Math.round((e as PerformanceResourceTiming).responseEnd - start),
      }));
    save();
  };
  save();
  const observer = new MutationObserver(soon);
  observer.observe(doc.body, { subtree: true, childList: true, attributes: true, characterData: true });
  const timers = SAMPLES_MS.map((ms) => setTimeout(look, ms));
  setTimeout(() => {
    observer.disconnect();
    timers.forEach(clearTimeout);
    look();
  }, WATCH_MS + 10);
  // The page may move on (a new conversation): the last look before it goes.
  view?.addEventListener("pagehide", look, { once: true });
}
