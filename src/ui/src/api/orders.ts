import { fileUrl } from "./files";
import {
  client,
  dataOf,
  formBody,
  type ReadHow,
  readHow,
  type Widened,
  withTuples,
} from "./client";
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
/** The one thing to do now for a receipt, as the server decided it for the page and the list. */
export type NextStep = components["schemas"]["NextStep"];
/** What the Next step does about its message, and the words for it. */
export type StepMessage = components["schemas"]["StepMessage"];
export type NextAction = components["schemas"]["NextAction"];
export type StartRun = components["schemas"]["StartRunRequest"];
export type EditorModel = components["schemas"]["EditorModel"];
export type Classification = components["schemas"]["ReclassifyRequest"]["classification"];
export type AskingCard = components["schemas"]["AskingCard"];
export type SellerTag = components["schemas"]["SellerTag"];

/** An order event on `GET /api/orders/{receipt}/events`: `seq` is the frame id, so a
 * reconnect passes the last one seen as `lastEventId`. */
export type OrderStreamEvent = OrderEvent & { seq: number };

/** The receipt in an order call's path. */
export function orderPath(receipt: number) {
  return { params: { path: { receipt } } };
}

/** A send the extension can't see (a phone's): it checks the order's conversation every
 * minute for the next ten. Best effort: a failure leaves it to the hourly check. */
export function watchSend(receipt: number): Promise<unknown> {
  return client.POST("/api/orders/{receipt}/send-watch", orderPath(receipt)).catch(() => null);
}

/** A write's answer on a receipt: the updated page, or nothing (a 204). A refusal (the order's
 * status forbids it, 409; or the request names something it can't take, 422) throws the
 * server's reason. */
export type OrderAnswer = Promise<{ data?: Widened<OrderPage> } | { data: undefined }>;

export async function getOrder(receipt: number, how: ReadHow = {}): Promise<OrderPage> {
  return withTuples<OrderPage>(
    await dataOf(client.GET("/api/orders/{receipt}", { ...orderPath(receipt), ...readHow(how) })),
  );
}

/** The Mockup dialog: this order's own template and position; `null` resets to the listing's. */
export function setOrderMockup(receipt: number, mockup: OrderMockup | null): OrderAnswer {
  return mockup === null
    ? client.DELETE("/api/orders/{receipt}/mockup", orderPath(receipt))
    : client.PUT("/api/orders/{receipt}/mockup", { ...orderPath(receipt), body: mockup });
}

/** **Supply a print file** on an order blocked on its print file: checked at once. */
export function supplyPrintFile(receipt: number, file: File): OrderAnswer {
  const form = new FormData();
  form.append("image", file, file.name);
  return client.POST("/api/orders/{receipt}/print-file", {
    ...orderPath(receipt),
    body: formBody(form),
  });
}

/** **I changed it on Etsy**: the ship-by date the seller moved to without the extension. */
export function recordShipBy(receipt: number, to: string): OrderAnswer {
  return client.POST("/api/orders/{receipt}/ship-by", { ...orderPath(receipt), body: { to } });
}

/** The note Etsy's *Update ship by date* dialog takes with `to`, for a phone to copy;
 * `null` when the message is off, which leaves Etsy's own. */
export async function getShipByNote(receipt: number, to: string): Promise<string | null> {
  const answer = await dataOf(
    client.GET("/api/orders/{receipt}/ship-by/note", {
      params: { path: { receipt }, query: { to } },
    }),
  );
  return answer.note;
}

/** The message the order sends next, as the app drafts it, and one the seller approved on its
 * way through the extension. */
export type OrderDraft = components["schemas"]["OrderDraft"];
export type OrderOutgoing = components["schemas"]["OrderOutgoing"];
export type Approval = components["schemas"]["Approval"];

/** **Send**: the extension sends these words on Etsy at its next poll. */
export function approveMessage(receipt: number, body: Approval): OrderAnswer {
  return client.POST("/api/orders/{receipt}/outbox", { ...orderPath(receipt), body });
}

/** **Cancel**: the approved message isn't sent, or a failed one is put aside. */
export function cancelMessage(receipt: number): OrderAnswer {
  return client.DELETE("/api/orders/{receipt}/outbox", orderPath(receipt));
}

/** No more late warnings about the order's present ship-by date. */
export function dismissShipBy(receipt: number): OrderAnswer {
  return client.POST("/api/orders/{receipt}/ship-by/dismiss", orderPath(receipt));
}

export function orderEventsUrl(receipt: number): string {
  return `/api/orders/${encodeURIComponent(String(receipt))}/events`;
}

/** The order's live updates: every event past `lastEventId` and word of any message past the
 * `heard` entries of the conversation, then each new one. */
export function openOrderEvents(
  receipt: number,
  { heard, ...options }: EventStreamOptions<OrderStreamEvent> & { heard: number },
): EventStreamHandle {
  return openEventStream<OrderStreamEvent>(`${orderEventsUrl(receipt)}?heard=${heard}`, options);
}

/** A picture in the order folder, by the path the order names it with: an answer's
 * `photo/…`, the row's `photo`, or `versions/<id>.png`. */
export function orderImageUrl(
  receipt: number,
  path: string,
  size: "file" | "thumbnail" | "editor" = "file",
  version?: string,
): string {
  return fileUrl("orders", receipt, path, {
    thumbnail: size === "thumbnail",
    editor: size === "editor",
    ...(version ? { version } : {}),
  });
}
