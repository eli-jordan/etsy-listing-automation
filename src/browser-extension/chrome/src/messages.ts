// What the content script and the popup ask the service worker (runtime messages are JSON).
import type { CapturedMessage, ExtensionOrder, MessageKind, NeedsYouOrder } from "./api";
import type { OutboxJob } from "./background/outbox";
import type { Report } from "./background/send-flow";
import type { SendOutcome } from "./etsy/send";
import type { HourlyResult, TabResults } from "./background/hourly";

type Failure = { ok: false; error: string };

export interface Status {
  build: string;
  appUrl: string;
  connected: boolean;
  detail: string | null;
  hourly: HourlyResult | null;
  nextHourly: number | null;
  /** The orders waiting on the seller; null when the app couldn't say. */
  needsYou: NeedsYouOrder[] | null;
}

export interface Replies {
  order: { ok: true; order: ExtensionOrder; appUrl: string; updated: boolean } | (Failure & { notCustom: boolean; appUrl: string });
  attachments: { ok: true; files: { name: string; dataUrl: string }[] } | Failure;
  captured: { ok: true; report: Report } | Failure;
  handoff: { ok: true };
  insertStarted: { ok: true; report: Report } | Failure;
  insertEnded: { ok: true };
  undone: { ok: true };
  /** The note for Etsy's ship-by dialog; null leaves Etsy's own. */
  shipByNote: { ok: true; note: string | null } | Failure;
  shipByMoved: { ok: true } | Failure;
  status: Status;
  checkNow: HourlyResult;
  setAppUrl: Status;
  openApp: { ok: true };
  refreshResult: { ok: true };
  /** The approved message this tab sends, with its files; null when it sends none. */
  outboxJob: { ok: true; job: (OutboxJob & { files: { name: string; dataUrl: string }[] }) | null } | Failure;
  /** Whether the tab may press now: the worker noted the press first. */
  outboxPressing: { ok: boolean };
  outboxDone: { ok: true };
}

export type Request =
  | { type: "order"; receipt: number }
  | { type: "attachments"; receipt: number }
  | { type: "captured"; receipt: number | null; messages: CapturedMessage[]; conversation: string | null }
  // The send flow (background/send-flow.ts), in order
  | { type: "handoff"; receipt: number; kind: MessageKind }
  | { type: "insertStarted"; receipt: number; messages: CapturedMessage[] }
  | { type: "insertEnded"; receipt: number; kind: MessageKind | null; ok: boolean }
  | { type: "undone"; receipt: number }
  // A new ship-by date, in the epoch seconds Etsy's dialog uses
  | { type: "shipByNote"; receipt: number; to: number }
  | { type: "shipByMoved"; receipt: number; to: number }
  | { type: "status" }
  | { type: "checkNow" }
  | { type: "setAppUrl"; url: string }
  | { type: "openApp"; path?: string }
  // A background tab sending a message the seller approved
  | { type: "outboxJob" }
  | { type: "outboxPressing"; claim: string }
  | { type: "outboxDone"; outcome: SendOutcome; conversation: string | null }
  | { [K in keyof TabResults]: { type: "refreshResult"; kind: K; data: TabResults[K] } }[keyof TabResults];

export function ask<R extends Request>(request: R): Promise<Replies[R["type"]]> {
  return chrome.runtime.sendMessage(request);
}
