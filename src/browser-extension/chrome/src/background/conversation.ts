// What the service worker does with a conversation the content script read. The app learns
// of a send only from the thread: after *Insert proof* the seller presses Etsy's Send, and the
// next capture finds a seller message it hasn't seen. That one is reported to /sent with the
// inserted kind, before the capture, which would otherwise record it as a plain message
// (technical design, *Sending through the extension*).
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

interface Deps {
  app: AppClient;
  store: Store;
  now?: () => number;
}

interface Inserted {
  kind: MessageKind | null;
  at: number;
}

/** A reply box filled and never sent (cleared by hand, the tab closed) stops counting: the
 * seller's next message days later is their own, not that proof. */
export const INSERT_KEPT_MS = 2 * 3_600_000;

const seenKey = (receipt: number) => `seen:${receipt}`;
const insertKey = (receipt: number) => `inserted:${receipt}`;

/** *Insert proof* filled the reply box: the seller's next message is that kind. */
export function rememberInsert(store: Store, receipt: number, kind: MessageKind | null, at = Date.now()) {
  return store.set(insertKey(receipt), { kind, at } satisfies Inserted);
}

/** Report one capture: its count for the zero-capture alert (design.md, *Proofs and the
 * Chrome extension*), new seller messages as sends, then every message. */
export async function capture(
  { app, store, now = Date.now }: Deps,
  receipt: number | null,
  messages: CapturedMessage[],
): Promise<Report> {
  await app.health({ page: "conversation", messages: messages.length });
  const report: Report = { recorded: [], sent: [], notCustom: false };
  if (receipt === null) return report;
  const seen = await store.get<string[]>(seenKey(receipt));
  try {
    if (seen) await reportSends({ app, store, now }, receipt, messages, seen, report);
    report.recorded = (await app.messages({ receipt, messages })).recorded;
  } catch (error) {
    if (!(error instanceof NotCustomOrder)) throw error;
    report.notCustom = true;
  }
  const sellers = messages.filter((m) => m.sender === "seller").map((m) => m.id);
  await store.set(seenKey(receipt), [...new Set([...(seen ?? []), ...sellers])]);
  return report;
}

async function reportSends(
  { app, store, now = Date.now }: Deps,
  receipt: number,
  messages: CapturedMessage[],
  seen: string[],
  report: Report,
) {
  for (const m of messages) {
    if (m.sender !== "seller" || seen.includes(m.id)) continue;
    const inserted = await store.get<Inserted | null>(insertKey(receipt));
    const fresh = inserted && now() - (inserted.at ?? 0) < INSERT_KEPT_MS;
    const kind = fresh ? inserted.kind : null;
    await app.sent({ receipt, message_id: m.id, kind, text: m.text, at: m.at ?? null });
    report.sent.push({ id: m.id, kind });
    if (inserted) await store.set(insertKey(receipt), null);
    seen.push(m.id);
    await store.set(seenKey(receipt), seen);
  }
}
