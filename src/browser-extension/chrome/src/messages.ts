// What the content script and the popup ask the service worker (runtime messages are JSON).
import type { CapturedMessage, ExtensionOrder, MessageKind } from "./api";
import type { Report } from "./background/conversation";
import type { HourlyResult, TabResults } from "./background/hourly";

type Failure = { ok: false; error: string };

export interface Status {
  build: string;
  appUrl: string;
  connected: boolean;
  detail: string | null;
  hourly: HourlyResult | null;
  nextHourly: number | null;
}

export interface Replies {
  order: { ok: true; order: ExtensionOrder; appUrl: string; updated: boolean } | (Failure & { notCustom: boolean; appUrl: string });
  attachments: { ok: true; files: { name: string; dataUrl: string }[] } | Failure;
  captured: { ok: true; report: Report } | Failure;
  insertStarted: { ok: true };
  insertEnded: { ok: true };
  handoff: { ok: true };
  status: Status;
  checkNow: HourlyResult;
  setAppUrl: Status;
  openApp: { ok: true };
  refreshResult: { ok: true };
}

export type Request =
  | { type: "order"; receipt: number }
  | { type: "attachments"; receipt: number }
  | { type: "captured"; receipt: number | null; messages: CapturedMessage[] }
  | { type: "insertStarted" }
  | { type: "insertEnded"; receipt: number; kind: MessageKind | null; ok: boolean }
  | { type: "handoff"; receipt: number; kind: MessageKind }
  | { type: "status" }
  | { type: "checkNow" }
  | { type: "setAppUrl"; url: string }
  | { type: "openApp"; path?: string }
  | { [K in keyof TabResults]: { type: "refreshResult"; kind: K; data: TabResults[K] } }[keyof TabResults];

export function ask<R extends Request>(request: R): Promise<Replies[R["type"]]> {
  return chrome.runtime.sendMessage(request);
}
