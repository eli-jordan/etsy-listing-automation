import { ApiError, type NameTaken, client, dataOf, formBody } from "./client";
import type { components } from "./schema";
import type { MediaFileSummary } from "../types";

/** One Google Fonts family: family, category, popularity rank (1 is the most used), weights. */
export type FontFamily = components["schemas"]["FontFamily"];
export type { NameTaken };

/** The TTF the renderer draws `family` with, for a `FontFace`: the browser and Node load the same
 * file. The renderer draws only 400 and 700 (the core's `fontWeightOf`). */
export function fontFileUrl(family: string, weight: 400 | 700): string {
  return `/api/fonts/file?${new URLSearchParams({ family, weight: String(weight) }).toString()}`;
}

/** `sticker:<set>/<name>` → its SVG's URL, or `null` for any other picture value. */
export function stickerUrl(src: string): string | null {
  const found = /^sticker:([a-z0-9_]+)\/([a-z0-9_]+)$/.exec(src);
  return found ? `/api/stickers/${found[1]}/${found[2]}.svg` : null;
}

/** Adds `file` to the shared `common-media/`. A name holding another file is refused with a
 * `409` whose `nameTakenOf` says a free name and the listings using it, unless `overwrite`. */
export function uploadCommonMedia(
  file: File,
  { overwrite = false }: { overwrite?: boolean } = {},
): Promise<MediaFileSummary> {
  const form = new FormData();
  form.append("file", file);
  return dataOf(
    client.POST("/api/common-media", { params: { query: { overwrite } }, body: formBody(form) }),
  );
}

/** What a taken upload name clashes with, or `null` for any other failure. */
export function nameTakenOf(exc: unknown): NameTaken | null {
  return exc instanceof ApiError ? exc.nameTaken : null;
}
