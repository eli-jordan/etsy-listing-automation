// The buyer simulator's calls to the server it is served by.
import { client, dataOf, formBody } from "../api/client";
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

const receiptPath = (receipt: number) => ({ params: { path: { receipt } } });

export function sendMessage(receipt: number, sender: Sender, text: string, files: File[]) {
  const form = new FormData();
  form.append("sender", sender);
  form.append("text", text);
  for (const file of files) form.append("files", file);
  return dataOf(
    client.POST("/api/simulator/conversations/{receipt}/messages", {
      ...receiptPath(receipt),
      body: formBody(form),
    }),
  );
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

export function purchase(form: PurchaseForm) {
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
  return dataOf(client.POST("/api/simulator/purchases", { body: formBody(body) }));
}
