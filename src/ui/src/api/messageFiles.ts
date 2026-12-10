import { client, dataOf } from "./client";
import type { components } from "./schema";

type Schemas = components["schemas"];

/** One message file of either family: the shared follow-up copy or a buyer-message file. */
export type MessageFile = Schemas["MessageFileBody"];
export type MessageFamily = "follow-ups" | "buyer-messages";
type Kind = Schemas["MessageFileCreate"]["kind"];

/** `body` written over `file`, refused (a `412`) when it changed since `file` was read.
 * `listing` names the custom listing whose buyer-message files these are. */
export function saveMessageFile(
  family: MessageFamily,
  file: Pick<MessageFile, "ref" | "revision">,
  body: string,
  listing?: string,
) {
  return dataOf(
    client.PATCH("/api/message-files/{family}", {
      params: {
        path: { family },
        query: listing === undefined ? {} : { listing },
        header: { "if-match": file.revision },
      },
      body: { ref: file.ref, body },
    }),
  );
}

/** A new common-copy file for `kind`, holding `body`. */
export function createMessageFile(
  family: MessageFamily,
  kind: Kind,
  body: string,
  listing?: string,
) {
  return dataOf(
    client.POST("/api/message-files/{family}", {
      params: { path: { family }, query: listing === undefined ? {} : { listing } },
      body: { kind, body },
    }),
  );
}
