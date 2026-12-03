import { api } from "./client";
import { type Refusal, refusalOf } from "./refusal";
import type { components } from "./schema";

export type BuyerMessages = components["schemas"]["BuyerMessagesResponse"];
export type BuyerMessageTemplate = components["schemas"]["BuyerMessageTemplateBody"];
export type BuyerMessageKind = BuyerMessageTemplate["kind"];
export type BuyerMessageOutcome = { kind: "saved"; template: BuyerMessageTemplate } | Refusal;

export async function getBuyerMessages(): Promise<BuyerMessages> {
  const { data, error } = await api.GET("/api/admin/settings/buyer-messages");
  if (data) return data;
  const detail = (error as { detail?: unknown } | undefined)?.detail;
  throw new Error(typeof detail === "string" ? detail : "Could not read the buyer messages");
}

/** The template's text, saved to its `common-copy/` file against `revision`. */
export async function saveBuyerMessage(
  kind: BuyerMessageKind,
  revision: string,
  body: string,
): Promise<BuyerMessageOutcome> {
  const { data, error } = await api.PUT("/api/admin/settings/buyer-messages/{kind}", {
    params: { path: { kind } },
    body: { revision, body },
  });
  if (data) return { kind: "saved", template: data };
  const refusal = refusalOf(error);
  if (refusal) return refusal;
  throw new Error("Could not save the message");
}
