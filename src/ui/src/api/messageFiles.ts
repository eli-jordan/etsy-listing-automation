import { api, detailMessage } from "./client";
import type { components } from "./schema";

type Schemas = components["schemas"];

/** One message file of either family: the shared follow-up copy or a buyer-message file. */
export type MessageFile = Schemas["MessageFileBody"];
export type MessageFamily = "follow-ups" | "buyer-messages";
type Kind = Schemas["MessageFileCreate"]["kind"];

/** A write the server refused: `stale` when the file changed on disk (nothing was written). */
export class MessageFileError extends Error {
  constructor(
    message: string,
    readonly stale: boolean,
  ) {
    super(message);
  }
}

async function written(
  request: Promise<{ data?: MessageFile; error?: unknown; response: Response }>,
  fallback: string,
): Promise<MessageFile> {
  const { data, error, response } = await request;
  if (data) return data;
  throw new MessageFileError(detailMessage(error, fallback), response.status === 412);
}

/** `body` written over `file`, refused as stale when it changed since `file` was read.
 * `listing` names the custom listing whose buyer-message files these are. */
export function saveMessageFile(
  family: MessageFamily,
  file: Pick<MessageFile, "ref" | "revision">,
  body: string,
  listing?: string,
) {
  return written(
    api.PATCH("/api/message-files/{family}", {
      params: {
        path: { family },
        query: listing === undefined ? {} : { listing },
        header: { "if-match": file.revision },
      },
      body: { ref: file.ref, body },
    }),
    `Could not save ${file.ref}`,
  );
}

/** A new common-copy file for `kind`, holding `body`. */
export function createMessageFile(
  family: MessageFamily,
  kind: Kind,
  body: string,
  listing?: string,
) {
  return written(
    api.POST("/api/message-files/{family}", {
      params: { path: { family }, query: listing === undefined ? {} : { listing } },
      body: { kind, body },
    }),
    "Could not create the file",
  );
}
