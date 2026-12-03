// The send flow, per receipt (technical design, *Sending through the extension*):
//
//   handed off ──▶ inserting ──▶ inserted ──▶ sent
//                      │             ├──▶ undone
//                      └─ failed     └──▶ expired, KEPT_MS without a send
//
// The app's send button opens the order with `#studio-assist=<kind>` (handed off), the panel
// fills Etsy's reply box (inserting, inserted), and the seller presses Etsy's Send. The app
// learns of a send only from the thread: the next capture finds a seller message it hasn't
// seen and reports it to /sent with the inserted kind, before the capture, which would
// otherwise record it as a plain message.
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

const KEY = {
  handoff: (receipt: number) => `handoff:${receipt}`,
  inserted: (receipt: number) => `inserted:${receipt}`,
  seen: (receipt: number) => `seen:${receipt}`, // seller message ids already on record
  insertingUntil: "insertingUntil", // one insert at a time holds back a reload
};

async function fetchImage(url: string): Promise<Blob> {
  const res = await fetch(url, { credentials: "omit", cache: "no-store" });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.blob();
}

export type SendFlow = ReturnType<typeof sendFlow>;

export function sendFlow({ app, store, now = Date.now, download = fetchImage }: SendFlowDeps) {
  const fresh = <T extends Step>(step: T | null | undefined): T | null =>
    step && now() - step.at < KEPT_MS ? step : null;

  /** Report one capture: its count for the zero-capture alert (design.md, *Proofs and the
   * Chrome extension*), new seller messages as sends, then every message. The first capture
   * of a thread takes its seller messages as history. */
  async function captured(receipt: number | null, messages: CapturedMessage[]): Promise<Report> {
    await app.health({ page: "conversation", messages: messages.length });
    const report: Report = { recorded: [], sent: [], notCustom: false };
    if (receipt === null) return report;
    const seen = await store.get<string[]>(KEY.seen(receipt));
    try {
      if (seen) await reportSends(receipt, messages, seen, report);
      const result = await app.messages({ receipt, messages });
      report.recorded = result.recorded;
      await sendAttachments(receipt, result.attachments ?? []);
    } catch (error) {
      if (!(error instanceof NotCustomOrder)) throw error;
      report.notCustom = true;
    }
    const sellers = messages.filter((m) => m.sender === "seller").map((m) => m.id);
    await store.set(KEY.seen(receipt), [...new Set([...(seen ?? []), ...sellers])]);
    return report;
  }

  /** Each one is on record before the next, so a send the app didn't take is reported again
   * at the next capture. A send of the inserted kind ends the hand-off. */
  async function reportSends(receipt: number, messages: CapturedMessage[], seen: string[], report: Report) {
    for (const m of messages) {
      if (m.sender !== "seller" || seen.includes(m.id)) continue;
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
        console.warn("studio assist: an attachment didn't reach the app", url, error);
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
