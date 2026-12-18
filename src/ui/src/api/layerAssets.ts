import { ApiError, type NameTaken, client, dataOf, formBody } from "./client";
import type { components, paths } from "./schema";
import type { MediaFileSummary } from "../types";

/** One Google Fonts family: family, category, popularity rank (1 is the most used), weights. */
export type FontFamily = components["schemas"]["FontFamily"];
export type Sticker = components["schemas"]["StickerBody"];
export type { NameTaken };

/** The TTF the renderer draws `family` with, for a `FontFace`: the browser and Node load the same
 * file. The renderer draws only 400 and 700 (the core's `fontWeightOf`). */
export function fontFileUrl(family: string, weight: 400 | 700): string {
  return `/api/fonts/file?${new URLSearchParams({ family, weight: String(weight) }).toString()}`;
}

type PictureQuery = paths["/api/layer-picture"]["get"]["parameters"]["query"];

/** The picture a layer's value names on an image of `listing`: the server finds the file, the
 * one the renderer draws. `version` changes the address, so a replaced file loads again.
 * `thumbnail` asks for a small copy, for a picker; `editor` a copy no longer than 900 px, for the
 * canvas, which draws a picture at its layer's box whatever its pixel size. */
export function layerPictureUrl(
  src: string,
  listing?: string,
  version = 0,
  { thumbnail = false, editor = false }: { thumbnail?: boolean; editor?: boolean } = {},
): string {
  const named = {
    src,
    ...(listing ? { listing } : {}),
    ...(thumbnail ? { thumbnail: "true" } : {}),
    ...(editor ? { editor: "true" } : {}),
  } satisfies Partial<Record<keyof PictureQuery, string>>;
  const query = new URLSearchParams(named);
  if (version) query.set("v", String(version));
  return `/api/layer-picture?${query.toString()}`;
}

interface UploadOptions {
  overwrite?: boolean;
}

function formOf(file: File) {
  const form = new FormData();
  form.append("file", file);
  return form;
}

/** Adds `file` to the shared `common-media/`. A name holding another file is refused with a
 * `409` whose `nameTakenOf` says a free name and the listings using it, unless `overwrite`. */
export function uploadCommonMedia(
  file: File,
  { overwrite = false }: UploadOptions = {},
): Promise<MediaFileSummary> {
  return dataOf(
    client.POST("/api/common-media", {
      params: { query: { overwrite } },
      body: formBody(formOf(file)),
    }),
  );
}

/** Adds a PNG to the seller's own stickers; a taken name is refused as for common media. */
export function uploadSticker(
  file: File,
  { overwrite = false }: UploadOptions = {},
): Promise<Sticker> {
  return dataOf(
    client.POST("/api/stickers", {
      params: { query: { overwrite } },
      body: formBody(formOf(file)),
    }),
  );
}

/** What a taken upload name clashes with, or `null` for any other failure. */
export function nameTakenOf(exc: unknown): NameTaken | null {
  return exc instanceof ApiError ? exc.nameTaken : null;
}
