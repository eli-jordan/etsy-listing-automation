import { api, detailMessage, formBody, withTuples } from "./client";
import type { components } from "./schema";
import { type EventStreamHandle, type EventStreamOptions, openEventStream } from "./sse";

export type OrderList = components["schemas"]["OrderList"];
export type OrderRow = components["schemas"]["OrderRow"];
export type OrderPage = components["schemas"]["OrderPage"];
/** A custom order's page: one whose custom part is there. */
export type CustomOrderPage = OrderPage & { custom: NonNullable<OrderPage["custom"]> };
export const isCustomOrder = (page: OrderPage): page is CustomOrderPage => page.custom !== null;
export type OrderEvent = components["schemas"]["OrderEvent"];
export type OrderRun = components["schemas"]["OrderRun"];
export type OrderMockup = components["schemas"]["OrderMockup"];
export type OrderTone = OrderRow["tone"];
export type BuyerReading = components["schemas"]["BuyerReading"];
export type TimelineEntry = components["schemas"]["TimelineEntry"];
/** One stage of an order's stepper and where the order is with it, as the server says. */
export type Stage = components["schemas"]["Stage"];
export type OrderVersion = components["schemas"]["Version"];
export type NextCard = components["schemas"]["NextCard"];
export type NextAction = components["schemas"]["NextAction"];
export type StartRun = components["schemas"]["StartRunRequest"];
export type EditorModel = components["schemas"]["EditorModel"];
export type Classification = components["schemas"]["ReclassifyRequest"]["classification"];
export type AskingCard = components["schemas"]["AskingCard"];
export type SellerTag = components["schemas"]["SellerTag"];

/** An order event on `GET /api/orders/{receipt}/events`: `seq` is the frame id, so a
 * reconnect passes the last one seen as `lastEventId`. */
export type OrderStreamEvent = OrderEvent & { seq: number };

export class OrdersApiError extends Error {}

/** An order-page action: the updated page, or the reason the order refused it (its status
 * forbids it, 409; or the request names something it can't take, 422). */
export type OrderActionResult =
  { kind: "done"; page: OrderPage } | { kind: "refused"; message: string };

const REFUSED = new Set([409, 422]);

interface Answer {
  data?: unknown;
  error?: unknown;
  response: Response;
}

function settle(answer: Answer, fallback: string): OrderActionResult {
  if (answer.data) return { kind: "done", page: withTuples<OrderPage>(answer.data as never) };
  const message = detailMessage(answer.error, fallback);
  if (REFUSED.has(answer.response.status)) return { kind: "refused", message };
  throw new OrdersApiError(message);
}

function path(receipt: number) {
  return { params: { path: { receipt } } };
}

export async function listOrders(): Promise<OrderList> {
  const { data, error } = await api.GET("/api/orders");
  if (error || !data) throw new OrdersApiError(detailMessage(error, "Could not load the orders"));
  return data;
}

/** **Sync orders**: take in new receipts from Etsy now, then the list. */
export async function syncOrders(): Promise<OrderList> {
  const { data, error } = await api.POST("/api/orders/sync");
  if (error || !data) throw new OrdersApiError(detailMessage(error, "The orders were not synced"));
  return data;
}

export async function getOrder(receipt: number): Promise<OrderPage> {
  const { data, error } = await api.GET("/api/orders/{receipt}", path(receipt));
  if (error || !data)
    throw new OrdersApiError(detailMessage(error, `Could not load order ${receipt}`));
  return withTuples<OrderPage>(data);
}

/** The version strip: only at Pick a proof and Review revision. */
export async function pickVersion(receipt: number, version: string): Promise<OrderActionResult> {
  const answer = await api.POST("/api/orders/{receipt}/current-version", {
    ...path(receipt),
    body: { version },
  });
  return settle(answer, "The version was not picked.");
}

/** The Mockup dialog: this order's own template and position; `null` resets to the listing's. */
export async function setOrderMockup(
  receipt: number,
  mockup: OrderMockup | null,
): Promise<OrderActionResult> {
  const answer =
    mockup === null
      ? await api.DELETE("/api/orders/{receipt}/mockup", path(receipt))
      : await api.PUT("/api/orders/{receipt}/mockup", { ...path(receipt), body: mockup });
  return settle(answer, "The mockup was not changed.");
}

/** "Not right?" on a buyer message: re-runs the transition as the seller says. */
export async function reclassifyMessage(
  receipt: number,
  message: string,
  classification: Classification,
): Promise<OrderActionResult> {
  const answer = await api.POST("/api/orders/{receipt}/messages/{message}/classification", {
    params: { path: { receipt, message } },
    body: { classification },
  });
  return settle(answer, "The message was not reclassified.");
}

/** *What was this message?* or *Not right?* on a seller message, for any order: the refusal
 * to show, empty once the order took it. */
export async function setMessageKind(
  receipt: number,
  message: string,
  kind: string,
): Promise<string> {
  const { error, response } = await api.POST("/api/orders/{receipt}/messages/{message}/kind", {
    params: { path: { receipt, message } },
    body: { kind },
  });
  return response.ok ? "" : detailMessage(error, "The message was not tagged.");
}

/** **Run design agent**: queues an edit or generate run with the seller's notes and budget. */
export async function startDesignRun(receipt: number, run: StartRun): Promise<OrderActionResult> {
  const answer = await api.POST("/api/orders/{receipt}/runs", { ...path(receipt), body: run });
  return settle(answer, "The design run was not started.");
}

/** **Make it anyway** on an extra revision request: the edit on the stored change notes. */
export async function makeExtraRevision(receipt: number): Promise<OrderActionResult> {
  const answer = await api.POST("/api/orders/{receipt}/extra-revision", path(receipt));
  return settle(answer, "The revision was not started.");
}

/** The listing's style reference, beside the buyer's photo in the Design editor. */
export function styleReferenceUrl(receipt: number): string {
  return `/api/orders/${encodeURIComponent(String(receipt))}/style-reference`;
}

/** **Retry now** on a blocked order. */
export async function retryOrder(receipt: number): Promise<OrderActionResult> {
  const answer = await api.POST("/api/orders/{receipt}/retry", path(receipt));
  return settle(answer, "The order was not retried.");
}

/** **Supply a print file** on an order blocked on its print file: checked at once. */
export async function supplyPrintFile(receipt: number, file: File): Promise<OrderActionResult> {
  const form = new FormData();
  form.append("image", file, file.name);
  const answer = await api.POST("/api/orders/{receipt}/print-file", {
    ...path(receipt),
    body: formBody(form),
  });
  return settle(answer, "The print file was not taken.");
}

/** **Fix with an agent**: a job in the order's T3 thread that only makes a print file. */
export async function startPrintFileRun(receipt: number): Promise<OrderActionResult> {
  const answer = await api.POST("/api/orders/{receipt}/print-file-run", path(receipt));
  return settle(answer, "The print file job was not started.");
}

/** **Print anyway**: the file that failed its checks goes to Printify as it is. */
export async function printAnyway(receipt: number): Promise<OrderActionResult> {
  const answer = await api.POST("/api/orders/{receipt}/print-anyway", path(receipt));
  return settle(answer, "The print file was not sent.");
}

/** Finish a run that stopped to ask and carried on in the order's T3 thread. */
export async function finishDesignRun(receipt: number, run: string): Promise<OrderActionResult> {
  const answer = await api.POST("/api/orders/{receipt}/runs/{run}/finish", {
    params: { path: { receipt, run } },
  });
  return settle(answer, "The design run was not finished.");
}

export function orderEventsUrl(receipt: number): string {
  return `/api/orders/${encodeURIComponent(String(receipt))}/events`;
}

/** The order's live updates: every event past `lastEventId`, then each new one. */
export function openOrderEvents(
  receipt: number,
  options: EventStreamOptions<OrderStreamEvent>,
): EventStreamHandle {
  return openEventStream<OrderStreamEvent>(orderEventsUrl(receipt), options);
}

/** A picture in the order folder, by the path the order names it with: an answer's
 * `photo/…`, the row's `photo`, or `versions/<id>.png`. */
export function orderImageUrl(
  receipt: number,
  path: string,
  size: "file" | "thumbnail" = "file",
): string {
  const segments = path.split("/").map(encodeURIComponent).join("/");
  return `/api/orders/${encodeURIComponent(String(receipt))}/images/${segments}/${size}`;
}
