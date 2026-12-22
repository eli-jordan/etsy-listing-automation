// The app's extension endpoints (PR 14), typed from the SPA's generated OpenAPI schema so a
// changed route or field fails `npm run typecheck` (technical design, *Chrome extension*).
// Only the service worker calls the app: a content script's fetch carries etsy.com's origin
// and runs into CORS and Local Network Access (spike 6).
import type { components, paths } from "../../../ui/src/api/schema";

type Schemas = components["schemas"];
export type ExtensionOrder = Schemas["ExtensionOrder"];
export type CapturedMessage = Schemas["CapturedMessage"];
export type CaptureReport = Schemas["CaptureReport"];
export type MessageKind = Schemas["PanelMessage"]["kind"];
export type Captured = Schemas["Captured"];
export type Sent = Schemas["Sent"];
export type NeedsYouOrder = Schemas["NeedsYouOrder"];
export type OutboxSend = Schemas["OutboxSend"];
export type OutboxClaim = Schemas["OutboxClaim"];
export type OutboxSent = Schemas["OutboxSent"];
export type OutboxFailed = Schemas["OutboxFailed"];
type Stale = Schemas["StaleExtension"]["detail"];

type Json<R> = R extends { content: { "application/json": infer B } } ? B : never;
type Ok<Op> = Op extends { responses: { 200: infer R } } ? Json<R> : never;
type Body<Op> = Op extends { requestBody: { content: { "application/json": infer B } } } ? B : never;

type VersionOp = paths["/api/extension/version"]["get"];
type OrderOp = paths["/api/extension/orders/{receipt}"]["get"];
type NeedsYouOp = paths["/api/extension/needs-you"]["get"];
type SendWatchOp = paths["/api/extension/send-watch"]["get"];
type MessagesOp = paths["/api/extension/messages"]["post"];
type SentOp = paths["/api/extension/sent"]["post"];
type HealthOp = paths["/api/extension/health"]["post"];
type AttachmentOp = paths["/api/extension/attachments"]["post"];
type ShipByOp = paths["/api/extension/orders/{receipt}/ship-by"];
type OutboxPath =
  | "/api/extension/outbox/{receipt}/claim"
  | "/api/extension/outbox/{receipt}/sent"
  | "/api/extension/outbox/{receipt}/failed";
type OrderQuery = NonNullable<OrderOp["parameters"]["query"]>;

export const VERSION_HEADER = "X-Extension-Version";
export const DEFAULT_APP_URL = "http://localhost:8000";
export const MESSAGE_KINDS: readonly MessageKind[] = [
  "proof",
  "revised-proof",
  "extra-revised-proof",
  "extra-revision-price",
  "photo-request",
  "reminder",
  "printing-notice",
  // Follow-ups, which every Etsy order can get
  "ship-by-extended",
  "shipped",
  "delivered",
  "review-request",
];

/** 409: the app has another build of the extension; reload to it (extension-updates.md). */
export class StaleExtension extends Error {
  constructor(readonly detail: Stale) {
    super(detail.message);
  }
}

function isStale(detail: unknown): detail is Stale {
  return typeof detail === "object" && detail !== null && "expected" in detail;
}

/** The app answers without the extension's routes: it needs updating. */
export class AppTooOld extends Error {
  constructor() {
    super("The app doesn't have the extension's routes yet. Update and restart the app.");
  }
}

/** 404: the receipt isn't a custom order the app knows. */
export class NotCustomOrder extends Error {}

export interface AppClient {
  version(): Promise<Ok<VersionOp>>;
  order(receipt: number, message?: OrderQuery["message"]): Promise<Ok<OrderOp>>;
  /** The orders waiting on the seller, for the popup. */
  needsYou(): Promise<Ok<NeedsYouOp>>;
  /** What to check this minute after sends the extension couldn't see (a phone's). */
  sendWatch(): Promise<Ok<SendWatchOp>>;
  /** The note for Etsy's ship-by dialog, for the new date `to`. */
  shipByNote(receipt: number, to: number): Promise<Ok<ShipByOp["get"]>>;
  /** The seller moved the order's ship-by date to `to` on Etsy. */
  shipByMoved(receipt: number, to: number): Promise<Ok<ShipByOp["post"]>>;
  messages(body: Body<MessagesOp>): Promise<Ok<MessagesOp>>;
  sent(body: Body<SentOp>): Promise<Ok<SentOp>>;
  health(body: Body<HealthOp>): Promise<Ok<HealthOp>>;
  image(path: string): Promise<Blob>;
  /** A buyer's photo, downloaded from Etsy, for the order's message `messageId`. */
  attachment(receipt: number, messageId: string, url: string, image: Blob): Promise<Ok<AttachmentOp>>;
  /** Starts sending the order's approved message, answered as it reads now; refused (409)
   * unless it is still approved, so it goes once. */
  outboxClaim(receipt: number): Promise<OutboxClaim>;
  /** The approved message, read back from the conversation; none for a ship-by date. */
  outboxSent(receipt: number, body: OutboxSent): Promise<void>;
  outboxFailed(receipt: number, body: OutboxFailed): Promise<void>;
}

/** A route the schema has: a removed or renamed endpoint fails the type check. */
const route = <P extends keyof paths>(path: P): P => path;

export function appClient(base: string, build: string, fetcher: typeof fetch = fetch): AppClient {
  const root = base.replace(/\/+$/, "");

  async function call<T>(path: string, init: RequestInit = {}, checked = true): Promise<T> {
    const headers = new Headers(init.headers);
    if (checked) headers.set(VERSION_HEADER, build);
    const res = await fetcher(root + path, { ...init, headers, cache: "no-store" });
    if (res.status === 409 && checked) {
      // A route's own refusal is a 409 too; only the build check's names the build expected.
      const { detail } = (await res.json()) as { detail?: unknown };
      if (isStale(detail)) throw new StaleExtension(detail);
      throw new Error(typeof detail === "string" ? detail : `${path}: HTTP 409`);
    }
    if (res.status === 404) {
      // FastAPI's own 404 for a route it lacks: an app from before these routes.
      const { detail } = (await res.json().catch(() => ({}))) as { detail?: unknown };
      if (detail === "Not Found") throw new AppTooOld();
      throw new NotCustomOrder(path);
    }
    if (res.status === 405) throw new AppTooOld();
    if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  function post<T>(path: string, body: unknown): Promise<T> {
    const init = { method: "POST", body: JSON.stringify(body) };
    return call<T>(path, { ...init, headers: { "Content-Type": "application/json" } });
  }

  const outbox = (path: OutboxPath, receipt: number) => route(path).replace("{receipt}", String(receipt));

  const shipBy = (receipt: number) =>
    route("/api/extension/orders/{receipt}/ship-by").replace("{receipt}", String(receipt));

  return {
    version: () => call(route("/api/extension/version"), {}, false),
    order: (receipt, message) =>
      call(
        route("/api/extension/orders/{receipt}").replace("{receipt}", String(receipt)) +
          (message ? `?message=${message}` : ""),
      ),
    needsYou: () => call(route("/api/extension/needs-you")),
    sendWatch: () => call(route("/api/extension/send-watch")),
    shipByNote: (receipt, to) => call(`${shipBy(receipt)}?to=${to}`),
    shipByMoved: (receipt, to) => post(shipBy(receipt), { to }),
    messages: (body) => post(route("/api/extension/messages"), body),
    sent: (body) => post(route("/api/extension/sent"), body),
    health: (body) => post(route("/api/extension/health"), body),
    attachment(receipt, messageId, url, image) {
      const form = new FormData();
      form.append("receipt", String(receipt));
      form.append("message_id", messageId);
      form.append("url", url);
      form.append("image", image, "attachment");
      return call(route("/api/extension/attachments"), { method: "POST", body: form });
    },
    outboxClaim: (receipt) => post(outbox("/api/extension/outbox/{receipt}/claim", receipt), {}),
    outboxSent: (receipt, body) => post(outbox("/api/extension/outbox/{receipt}/sent", receipt), body),
    outboxFailed: (receipt, body) => post(outbox("/api/extension/outbox/{receipt}/failed", receipt), body),
    async image(path) {
      const res = await fetcher(new URL(path, root + "/").toString(), { cache: "no-store" });
      if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
      return res.blob();
    },
  };
}
