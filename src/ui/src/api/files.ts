import { client, dataOf, formBody } from "./client";
import type { components } from "./schema";

export type FileScope = components["schemas"]["FileScope"];

/** The owner of the files the whole shop shares (`common-media`, `designs`, `test-designs`). */
export const SHOP = "shop";

interface FileOptions {
  /** A picture small enough for a list; a video answers 415, since `<video>` draws its own poster. */
  thumbnail?: boolean;
  /** A picture big enough for a phone page's hero (1200px), still far lighter than the file. */
  preview?: boolean;
  /** Changes the address, so a replaced file loads again. */
  version?: string;
}

/** `GET /api/files/{scope}/{owner}/{path}`. The path travels as one encoded segment, so a
 * `./` ref reaches the server as written rather than normalised away by the browser. */
export function fileUrl(
  scope: FileScope,
  owner: string | number,
  path: string,
  { thumbnail = false, preview = false, version }: FileOptions = {},
): string {
  const query = new URLSearchParams();
  if (thumbnail) query.set("thumbnail", "1");
  if (preview) query.set("preview", "1");
  if (version) query.set("v", version);
  const search = query.toString();
  const url = `/api/files/${scope}/${encodeURIComponent(String(owner))}/${encodeURIComponent(path)}`;
  return search === "" ? url : `${url}?${search}`;
}

/** Upload new: `file` saved to `common-media/` as `name`. A name a different picture holds
 * answers a 409 `ApiError` carrying `suggestion` and `usedBy`, unless `overwrite`. */
export function uploadCommonMedia(
  file: File,
  name: string,
  overwrite = false,
): Promise<components["schemas"]["MediaFileSummary"]> {
  const form = new FormData();
  form.append("file", file, name);
  return dataOf(
    client.POST("/api/common-media", {
      params: { query: { overwrite } },
      body: formBody(form),
    }),
  );
}
