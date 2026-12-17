import type { components } from "./schema";

export type FileScope = components["schemas"]["FileScope"];

/** The owner of the files the whole shop shares (`common-media`, `designs`, `test-designs`). */
export const SHOP = "shop";

interface FileOptions {
  /** A picture small enough for a list; a video answers 415, since `<video>` draws its own poster. */
  thumbnail?: boolean;
  /** A picture big enough for a phone page's hero (1200px), still far lighter than the file. */
  preview?: boolean;
  /** A 900px WebP for fit-to-screen lightbox review, far smaller than a raw multi-MB PNG. */
  editor?: boolean;
  /** Changes the address, so a replaced file loads again. */
  version?: string;
}

/** `GET /api/files/{scope}/{owner}/{path}`. The path travels as one encoded segment, so a
 * `./` ref reaches the server as written rather than normalised away by the browser. */
export function fileUrl(
  scope: FileScope,
  owner: string | number,
  path: string,
  { thumbnail = false, preview = false, editor = false, version }: FileOptions = {},
): string {
  const query = new URLSearchParams();
  if (thumbnail) query.set("thumbnail", "1");
  if (preview) query.set("preview", "1");
  if (editor) query.set("editor", "1");
  if (version) query.set("v", version);
  const search = query.toString();
  const url = `/api/files/${scope}/${encodeURIComponent(String(owner))}/${encodeURIComponent(path)}`;
  return search === "" ? url : `${url}?${search}`;
}
