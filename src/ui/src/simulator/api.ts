// The buyer simulator's calls to the server it is served by.
import { api, detailMessage, formBody } from "../api/client";
import type { components } from "../api/schema";

export type Overview = components["schemas"]["SimulatorOverview"];
export type Summary = components["schemas"]["ConversationSummary"];
export type Conversation = components["schemas"]["ConversationDetail"];
export type Message = components["schemas"]["SimMessageOut"];
export type Listing = components["schemas"]["SimListing"];
export type Question = components["schemas"]["SimQuestion"];
export type OrderState = components["schemas"]["OrderState"];
export type OrderControls = components["schemas"]["SimOrderControls"];
export type OrderAction = components["schemas"]["SimAction"]["action"];
export type Sender = Message["sender"];

function failure(error: unknown, fallback: string): Error {
  return new Error(detailMessage(error, fallback));
}

export async function getOverview(): Promise<Overview> {
  const { data, error } = await api.GET("/api/simulator");
  if (data) return data;
  throw failure(error, "The simulator didn't answer. Is it still running?");
}

export async function getConversation(receipt: number): Promise<Conversation> {
  const { data, error } = await api.GET("/api/simulator/conversations/{receipt}", {
    params: { path: { receipt } },
  });
  if (data) return data;
  throw failure(error, "Couldn't load the conversation");
}

export async function getListings(): Promise<Listing[]> {
  const { data, error } = await api.GET("/api/simulator/listings");
  if (data) return data;
  throw failure(error, "Couldn't load the listings");
}

export async function sendMessage(receipt: number, sender: Sender, text: string, files: File[]) {
  const form = new FormData();
  form.append("sender", sender);
  form.append("text", text);
  for (const file of files) form.append("files", file);
  const { data, error } = await api.POST("/api/simulator/conversations/{receipt}/messages", {
    params: { path: { receipt } },
    body: formBody(form),
  });
  if (data) return data;
  throw failure(error, "The message wasn't sent");
}

export async function markConversations(receipts: number[], unread: boolean): Promise<void> {
  const { error, response } = await api.POST("/api/simulator/conversations/mark", {
    body: { receipts, unread },
  });
  if (!response.ok) throw failure(error, "Couldn't mark the conversations");
}

export async function skipDeadline(receipt: number) {
  const { data, error } = await api.POST("/api/simulator/conversations/{receipt}/skip-deadline", {
    params: { path: { receipt } },
  });
  if (data) return data;
  throw failure(error, "Couldn't skip the deadline");
}

export interface PurchaseForm {
  listing: string;
  buyer: string;
  country: "GB" | "US";
  colour: string;
  size: string;
  answers: Record<string, string>;
  note: string;
  photo: { question: string; file: File } | null;
  skipDesign: boolean;
}

export async function purchase(form: PurchaseForm) {
  const body = new FormData();
  body.append("listing", form.listing);
  body.append("buyer", form.buyer);
  body.append("country", form.country);
  body.append("colour", form.colour);
  body.append("size", form.size);
  body.append("answers", JSON.stringify(form.answers));
  body.append("note", form.note);
  if (form.skipDesign) body.append("skip_design", "true");
  if (form.photo) {
    body.append("photo_question", form.photo.question);
    body.append("photo", form.photo.file);
  }
  const { data, error } = await api.POST("/api/simulator/purchases", { body: formBody(body) });
  if (data) return data;
  throw failure(error, "The purchase didn't go through");
}

export async function getControls(receipt: number): Promise<OrderControls> {
  const { data, error } = await api.GET("/api/simulator/orders/{receipt}", {
    params: { path: { receipt } },
  });
  if (data) return data;
  throw failure(error, "Couldn't load the order's controls");
}

export async function act(
  receipt: number,
  action: OrderAction,
  review?: { rating: number; text: string },
) {
  const { data, error } = await api.POST("/api/simulator/orders/{receipt}/{action}", {
    params: { path: { receipt, action } },
    body: review ?? null,
  });
  if (data) return data;
  throw failure(error, "That didn't work");
}
