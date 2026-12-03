import { templateDesignPreviewUrl, templatePhotoUrl, templateThumbnailUrl } from "./api/calibrator";
import {
  commonMediaFileUrl,
  commonMediaThumbnailUrl,
  listingMediaFileUrl,
  listingMediaThumbnailUrl,
  listingScenePreviewUrl,
} from "./api/listings";
import {
  listingTemplateMediaFileUrl,
  listingTemplateMediaThumbnailUrl,
} from "./api/listingTemplates";
import type { MediaEntry, TemplateSummary } from "./types";

/** The domain questions about a `media:` entry (its name, kind, picture and
 * source file), layered over the api modules' one-per-endpoint URL builders. */

export type PictureSize = "tile" | "full";

export function refName(ref: string): string {
  const file = ref.split("/").pop() ?? ref;
  return file.replace(/\.[^.]+$/, "");
}

function commonMediaPath(ref: string): string {
  const prefix = "common-media/";
  return ref.startsWith(prefix) ? ref.slice(prefix.length) : ref;
}

function isListingLocal(ref: string): boolean {
  return ref.startsWith("./");
}

/** `core/config/media.py`'s `media_kind`, mirrored. */
export function mediaKind(entry: MediaEntry): "image" | "video" {
  if (typeof entry !== "string") return "image";
  return /\.(mp4|mov)$/i.test(entry) ? "video" : "image";
}

export interface SceneSource {
  listing: string;
  version: string;
  /** Each template's saved-position signature. */
  positions?: Readonly<Record<string, string>>;
  /** A custom listing's: each gallery scene's sample signature, by `sceneKey`. */
  samples?: Readonly<Record<string, string>>;
}

/** A scene's key, as `render_file` keys it: the template, then its colour if it has one. */
export const sceneKey = (template: string, colour: string | null) =>
  colour === null ? template : `${template}/${colour}`;

export function sceneSource(
  listing: string,
  designVersion: string | null | undefined,
  positions?: Readonly<Record<string, string>>,
): SceneSource | null {
  if (listing === "" || designVersion === null || designVersion === undefined) return null;
  return positions === undefined
    ? { listing, version: designVersion }
    : { listing, version: designVersion, positions };
}

export function mediaLabel(entry: MediaEntry): string {
  if (typeof entry === "string") return refName(entry);
  return entry.colour ? `${entry.template} · ${entry.colour}` : entry.template;
}

export function isInMedia(
  media: readonly MediaEntry[],
  template: string,
  colour: string | null,
): boolean {
  return media.some(
    (m) => typeof m !== "string" && m.template === template && (m.colour ?? null) === colour,
  );
}

export function missingColours(
  media: readonly MediaEntry[],
  colors: readonly string[],
  template: string,
): string[] {
  return colors.filter((c) => !isInMedia(media, template, c));
}

export function pictureFor(
  entry: MediaEntry,
  artwork: Artwork | null,
  size: PictureSize = "full",
  owner: MediaOwner | string | null = null,
): string {
  if (typeof entry === "string") return filePicture(entry, size, ownerOf(owner));
  return templatePicture(entry.template, entry.colour ?? null, artwork, size);
}

/** What a render composites onto a template's photo: a saved listing's
 * artwork, or, in the listing-template editor, one design picked to preview
 * with. The test design is an object so its library id cannot pass for a
 * workspace design's name: they name files in different directories. */
export type Artwork = SceneSource | string | { testDesign: string };

/** Whose directory a `./` ref is resolved against (ADR-0047). `copies`: an unsaved
 * listing template's planned `./assets/` refs, each mapped to the ref `name` keeps it under. */
export interface MediaOwner {
  kind: "listing" | "listing-template";
  name: string;
  copies?: Readonly<Record<string, string>>;
}

/** A bare string is a listing's name -- what every listing caller passes. */
function ownerOf(owner: MediaOwner | string | null): MediaOwner | null {
  if (owner === null || owner === "") return null;
  return typeof owner === "string" ? { kind: "listing", name: owner } : owner;
}

function ownFilePicture(owner: MediaOwner, name: string, tile: boolean): string {
  if (owner.kind === "listing-template") {
    return tile
      ? listingTemplateMediaThumbnailUrl(owner.name, name)
      : listingTemplateMediaFileUrl(owner.name, name);
  }
  return tile ? listingMediaThumbnailUrl(owner.name, name) : listingMediaFileUrl(owner.name, name);
}

function filePicture(ref: string, size: PictureSize, owner: MediaOwner | null): string {
  const tile = size === "tile" && mediaKind(ref) === "image";
  if (isListingLocal(ref)) {
    if (owner === null) return "";
    return ownFilePicture(owner, (owner.copies?.[ref] ?? ref).slice(2), tile);
  }
  const name = commonMediaPath(ref);
  return tile ? commonMediaThumbnailUrl(name) : commonMediaFileUrl(name);
}

export function ownedTile(entry: MediaEntry, owner: MediaOwner): string {
  return pictureFor(entry, null, "tile", owner);
}

export function templatePicture(
  template: string,
  colour: string | null,
  artwork: Artwork | null,
  size: PictureSize = "full",
): string {
  if (size === "tile") return templateThumbnailUrl(template, colour);
  if (artwork === null) return templatePhotoUrl(template, colour);
  if (typeof artwork === "string" || "testDesign" in artwork) {
    return templateDesignPreviewUrl(template, artwork, colour);
  }
  const position = artwork.positions?.[template];
  const sample = artwork.samples?.[sceneKey(template, colour)];
  const version = [artwork.version, position, sample].filter(Boolean).join(".");
  return listingScenePreviewUrl(artwork.listing, template, colour, version);
}

export function scenePath(
  template: TemplateSummary | undefined,
  templateName: string,
  colour: string | null,
): string {
  const served = template?.photos.find((p) => (p.colour ?? null) === colour);
  if (served !== undefined) return served.file;
  return `mockup-templates/${templateName}/${colour ?? "scene"}.png`;
}
