import { api, detailMessage } from "./client";
import type { components } from "./schema";

export type { MessageFile } from "./messageFiles";

type Schemas = components["schemas"];

/** A custom listing's Buyer messages tab: its files, placeholders and samples. Which source each
 * message uses saves with the listing (`custom.messages`) through the listing's autosave. */
export type ListingBuyerMessages = Schemas["ListingBuyerMessages"];
export type MessageKind = Schemas["MessageKindInfo"]["kind"];
export type MessageKindInfo = Schemas["MessageKindInfo"];
export type MessageSource = Schemas["MessageSource"];
export type Placeholder = Schemas["PlaceholderInfo"];
export type SampleOrder = Schemas["SampleOrderInfo"];
export type MessagePreview = Schemas["MessagePreview"];

const path = (listing: string) => ({ params: { path: { name: listing } } });

export async function getListingMessages(listing: string): Promise<ListingBuyerMessages> {
  const { data, error } = await api.GET("/api/listings/{name}/buyer-messages", path(listing));
  if (!data) throw new Error(detailMessage(error, "Could not read the buyer messages"));
  return data;
}

/** `text` filled as `sample` would read it, by the rule drafts use; refused (thrown) on a
 * placeholder the listing lacks. */
export async function previewMessage(
  listing: string,
  kind: MessageKind,
  text: string,
  sample: string | null,
): Promise<MessagePreview> {
  const { data, error } = await api.POST("/api/listings/{name}/buyer-messages/preview", {
    ...path(listing),
    body: { kind, text, sample },
  });
  if (!data) throw new Error(detailMessage(error, "Could not preview the message"));
  return data;
}
