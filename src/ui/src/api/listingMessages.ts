import { api, detailMessage } from "./client";
import type { components } from "./schema";

type Schemas = components["schemas"];

/** A custom listing's Buyer messages tab: its files, placeholders and samples. Which source each
 * message uses saves with the listing (`custom.messages`) through the listing's autosave. */
export type ListingBuyerMessages = Schemas["ListingBuyerMessages"];
export type MessageKind = Schemas["MessageKindInfo"]["kind"];
export type MessageKindInfo = Schemas["MessageKindInfo"];
export type MessageFile = Schemas["MessageFileBody"];
export type MessageSource = Schemas["MessageSource"];
export type Placeholder = Schemas["PlaceholderInfo"];
export type SampleOrder = Schemas["SampleOrderInfo"];
export type MessagePreview = Schemas["MessagePreview"];

/** A write the server refused: `stale` when the file changed on disk (nothing was written). */
export class MessageFileError extends Error {
  constructor(
    message: string,
    readonly stale: boolean,
  ) {
    super(message);
  }
}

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

async function written(
  request: Promise<{ data?: MessageFile; error?: unknown; response: Response }>,
  fallback: string,
): Promise<MessageFile> {
  const { data, error, response } = await request;
  if (data) return data;
  throw new MessageFileError(detailMessage(error, fallback), response.status === 412);
}

export function saveMessageFile(listing: string, file: MessageFile, body: string) {
  return written(
    api.POST("/api/listings/{name}/buyer-messages/files/save", {
      ...path(listing),
      body: { ref: file.ref, revision: file.revision, body },
    }),
    `Could not save ${file.ref}`,
  );
}

export function createMessageFile(listing: string, kind: MessageKind, body: string) {
  return written(
    api.POST("/api/listings/{name}/buyer-messages/files", {
      ...path(listing),
      body: { kind, body },
    }),
    "Could not create the file",
  );
}

export function addMessageTarget(listing: string, file: MessageFile) {
  return written(
    api.POST("/api/listings/{name}/buyer-messages/files/target", {
      ...path(listing),
      body: { ref: file.ref, revision: file.revision },
    }),
    `Could not use ${file.ref} as a message`,
  );
}

export function resetMessageFile(listing: string, file: MessageFile) {
  return written(
    api.POST("/api/listings/{name}/buyer-messages/files/reset", {
      ...path(listing),
      body: { ref: file.ref, revision: file.revision },
    }),
    `Could not reset ${file.ref}`,
  );
}
