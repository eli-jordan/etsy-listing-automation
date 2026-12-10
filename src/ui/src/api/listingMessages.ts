import { client, dataOf } from "./client";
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

export function getListingMessages(listing: string): Promise<ListingBuyerMessages> {
  return dataOf(client.GET("/api/listings/{name}/buyer-messages", path(listing)));
}

/** `text` filled as `sample` would read it, by the rule drafts use; refused (thrown) on a
 * placeholder the listing lacks. */
export function previewMessage(
  listing: string,
  kind: MessageKind,
  text: string,
  sample: string | null,
): Promise<MessagePreview> {
  const body = { kind, text, sample };
  return dataOf(
    client.POST("/api/listings/{name}/buyer-messages/preview", { ...path(listing), body }),
  );
}
