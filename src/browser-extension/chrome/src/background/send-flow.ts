// The send flow, per receipt (technical design, *Sending through the extension*):
//
//   handed off ──▶ inserting ──▶ inserted ──▶ sent
//                      │             ├──▶ undone
//                      └─ failed     └──▶ expired, KEPT_MS without a send
//
// The app's send button opens the order with `#studio-assist=<kind>` (handed off), the panel
// fills Etsy's reply box (inserting, inserted), and the seller presses Etsy's Send. The app
// learns of a send only from the thread: the next capture finds a seller message newer than
// any message an earlier capture saw, and reports it to /sent with the inserted kind, before
// the capture, which would otherwise record it as a plain message.
//
// This module owns every piece of that state and its expiry. The keys keep the format the
// installed build already wrote, so a reload between insert and Send loses nothing.
import {
  NotCustomOrder,
  type AppClient,
  type CapturedMessage,
  type MessageKind,
} from "../api";
import type { Store } from "./store";

export interface Report {
  recorded: string[];
  sent: { id: string; kind: MessageKind | null }[];
  notCustom: boolean;
  historyVerified?: boolean;
}

export interface SendFlowDeps {
  app: AppClient;
  store: Store;
  now?: () => number;
  /** Downloads an Etsy image URL; the service worker's own fetch, which Etsy's CDN answers. */
  download?: (url: string) => Promise<Blob>;
}

/** A hand-off or an insert the seller never followed with a Send stops counting: their next
 * message days later is their own, not that proof. */
export const KEPT_MS = 2 * 3_600_000;
/** How long an insert holds back a reload when the panel never says it ended. */
export const INSERT_MS = 60_000;

interface Step {
  kind: MessageKind | null;
  at: number;
}

/** The newest dated message the thread's earlier captures saw, and how many seller messages
 * share its minute (Etsy shows times to the minute). */
interface Newest {
  at: number;
  sellers: number;
}

const KEY = {
  handoff: (receipt: number) => `handoff:${receipt}`,
  inserted: (receipt: number) => `inserted:${receipt}`,
  seen: (receipt: number) => `seen:${receipt}`, // seller message ids already on record
  newest: (receipt: number) => `newest:${receipt}`, // a Newest, the bar a send must pass
  insertingUntil: "insertingUntil", // one insert at a time holds back a reload
};

async function fetchImage(url: string): Promise<Blob> {
  const res = await fetch(url, { credentials: "omit", cache: "no-store" });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.blob();
}

const timeOf = (m: CapturedMessage) => (m.at ? Date.parse(m.at) : NaN);

/** The newest dated message among those `counted`, and the seller messages at its minute. */
function newestOf(messages: CapturedMessage[], counted?: (m: CapturedMessage) => boolean): Newest | null {
  let newest: Newest | null = null;
  for (const m of messages) {
    const t = timeOf(m);
    if (Number.isNaN(t) || (counted && !counted(m))) continue;
    if (!newest || t > newest.at) newest = { at: t, sellers: 0 };
    if (t === newest.at && m.sender === "seller") newest.sellers++;
  }
  return newest;
}

function later(a: Newest | null | undefined, b: Newest | null): Newest | null {
  if (!a || !b) return a ?? b;
  if (a.at !== b.at) return a.at > b.at ? a : b;
  return { at: a.at, sellers: Math.max(a.sellers, b.sellers) };
}

/** The seller messages that are new sends: dated after the bar, or at its minute past the
 * seller messages already counted there. Ids alone can't tell: Etsy renders older messages
 * only as the seller scrolls up, and a message's id hashes its shown day and time, so an old
 * message can come with an id never seen. Undatable ones stay history. */
function newSends(messages: CapturedMessage[], seen: string[], bar: Newest | null): CapturedMessage[] {
  if (!bar) return [];
  let atBar = 0;
  return messages.filter((m) => {
    if (m.sender !== "seller") return false;
    const t = timeOf(m);
    if (t === bar.at) atBar++;
    if (seen.includes(m.id)) return false;
    return t > bar.at || (t === bar.at && atBar > bar.sellers);
  });
}

/** The bar for a thread captured with no dated message yet, as a new conversation opened from
 * the order is: anything the seller sends from this minute on is a send. Etsy shows times to
 * the minute, so a message sent in the minute of the capture reads as that minute's start. */
function emptyThreadBar(now: number): Newest {
  return { at: Math.floor(now / 60_000) * 60_000 - 1, sellers: 0 };
}

export type SendFlow = ReturnType<typeof sendFlow>;

export function sendFlow({ app, store, now = Date.now, download = fetchImage }: SendFlowDeps) {
  const fresh = <T extends Step>(step: T | null | undefined): T | null =>
    step && now() - step.at < KEPT_MS ? step : null;

  /** Report one capture: its count for the zero-capture alert (design.md, *Proofs and the
   * Chrome extension*), new seller messages as sends, then every message. The first capture
   * of a thread takes its seller messages as history. `conversation` is the thread's id in its
   * `/messages/<id>` address, which a phone opens in the Sell on Etsy app. */
  async function captured(
    receipt: number | null,
    messages: CapturedMessage[],
    conversation: string | null = null,
    historyComplete = false,
  ): Promise<Report> {
    await app.health({ page: "conversation", messages: messages.length });
    const report: Report = { recorded: [], sent: [], notCustom: false };
    if (receipt === null) return report;
    const seen = await store.get<string[]>(KEY.seen(receipt));
    // A thread first seen by a build without the bar takes it from the messages it knows.
    const bar =
      (await store.get<Newest>(KEY.newest(receipt))) ??
      newestOf(messages, (m) => m.sender === "seller" && Boolean(seen?.includes(m.id)));
    try {
      if (seen) await reportSends(receipt, newSends(messages, seen, bar), seen, report);
      const conversation_id = conversation && /^\d+$/.test(conversation) ? Number(conversation) : null;
      const result = await app.messages({
        receipt, messages, conversation_id, history_complete: historyComplete,
      });
      report.recorded = result.recorded;
      if (result.history_verified != null) report.historyVerified = result.history_verified;
      await sendAttachments(receipt, result.attachments ?? []);
    } catch (error) {
      if (!(error instanceof NotCustomOrder)) throw error;
      report.notCustom = true;
    }
    const sellers = messages.filter((m) => m.sender === "seller").map((m) => m.id);
    await store.set(KEY.seen(receipt), [...new Set([...(seen ?? []), ...sellers])]);
    await store.set(KEY.newest(receipt), later(bar, newestOf(messages)) ?? emptyThreadBar(now()));
    return report;
  }

  /** Each one is on record before the next, so a send the app didn't take is reported again
   * at the next capture. A send of the inserted kind ends the hand-off. */
  async function reportSends(receipt: number, sends: CapturedMessage[], seen: string[], report: Report) {
    for (const m of sends) {
      const inserted = await store.get<Step | null>(KEY.inserted(receipt));
      const kind = fresh(inserted)?.kind ?? null;
      await app.sent({ receipt, message_id: m.id, kind, text: m.text, at: m.at ?? null });
      report.sent.push({ id: m.id, kind });
      if (inserted) await store.set(KEY.inserted(receipt), null);
      if (kind) await store.set(KEY.handoff(receipt), null);
      seen.push(m.id);
      await store.set(KEY.seen(receipt), seen);
    }
  }

  /** Each photo the app asked for. One that fails to download or post is asked for again at
   * the next capture, so it doesn't stop the others. */
  async function sendAttachments(receipt: number, wanted: { message_id: string; url: string }[]) {
    for (const { message_id: messageId, url } of wanted) {
      try {
        await app.attachment(receipt, messageId, url, await download(url));
      } catch (error) {
        console.warn("listings extension: an attachment didn't reach the app", url, error);
      }
    }
  }

  return {
    /** The app's send button opened this order with a message kind. */
    handedOff: (receipt: number, kind: MessageKind) =>
      store.set(KEY.handoff(receipt), { kind, at: now() } satisfies Step),

    /** The kind to ask the app for: the hand-off's, until it's sent or expires. */
    async kindFor(receipt: number): Promise<MessageKind | undefined> {
      const handoff = await store.get<Step | null>(KEY.handoff(receipt));
      if (handoff && !fresh(handoff)) await store.set(KEY.handoff(receipt), null);
      return fresh(handoff)?.kind ?? undefined;
    },

    captured,

    /** Holds back a reload, then captures the thread: the seller messages already there must
     * be on record as history first, or the sent proof would be taken for history too and
     * never reach /sent. A capture that fails starts no insert. */
    async insertStarted(receipt: number, messages: CapturedMessage[]): Promise<Report> {
      await store.set(KEY.insertingUntil, now() + INSERT_MS);
      try {
        return await captured(receipt, messages);
      } catch (error) {
        await store.set(KEY.insertingUntil, 0);
        throw error;
      }
    },

    /** The reply box is filled (`ok`): the seller's next message in this thread is that kind. */
    async insertEnded(receipt: number, kind: MessageKind | null, ok: boolean) {
      await store.set(KEY.insertingUntil, 0);
      if (ok) await store.set(KEY.inserted(receipt), { kind, at: now() } satisfies Step);
    },

    /** The seller emptied the reply box: what they send next is their own message. */
    undone: (receipt: number) => store.set(KEY.inserted(receipt), null),

    /** An insert is running, so a reload would cut it off (extension-updates.md). */
    inserting: async () => now() < ((await store.get<number>(KEY.insertingUntil)) ?? 0),
  };
}
