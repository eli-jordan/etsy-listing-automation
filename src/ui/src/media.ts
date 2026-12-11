import { templateDesignPreviewUrl, templatePhotoUrl, templateThumbnailUrl } from "./api/calibrator";
import { fileUrl, SHOP } from "./api/files";
import { listingScenePreviewUrl } from "./api/listings";
import type { FileMediaEntry, MediaEntry, TemplateMediaEntry, TemplateSummary } from "./types";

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

export function isMockup(entry: MediaEntry | undefined): entry is TemplateMediaEntry {
  return typeof entry === "object" && "template" in entry;
}

/** The gallery's `index`th entry when it is a mockup. */
export function mockupAt(
  media: readonly MediaEntry[],
  index: number | null,
): TemplateMediaEntry | undefined {
  const entry = index === null ? undefined : media[index];
  return isMockup(entry) ? entry : undefined;
}

export function fileRef(entry: FileMediaEntry | string): string {
  return typeof entry === "string" ? entry : entry.ref;
}

/** `core/config/media.py`'s `media_kind`, mirrored. */
export function mediaKind(entry: MediaEntry): "image" | "video" {
  if (isMockup(entry)) return "image";
  return /\.(mp4|mov)$/i.test(fileRef(entry)) ? "video" : "image";
}

export interface SceneSource {
  listing: string;
  version: string;
  /** Each template's saved-position signature. */
  positions?: Readonly<Record<string, string>>;
}

/** The scene-preview `entry` a mockup is drawn with: its sample and its overlays, the parts of
 * the entry the saved listing can't say once two mockups share a template and colour. `null`
 * without either, which leaves the URL as a plain scene's. */
export function mediaPreviewEntry(entry: TemplateMediaEntry | undefined): string | null {
  const sample = entry?.sample ?? undefined;
  const overlays = entry?.overlays?.length ? entry.overlays : undefined;
  return sample || overlays ? JSON.stringify({ sample, overlays }) : null;
}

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
  if (!isMockup(entry)) return refName(fileRef(entry));
  return entry.colour ? `${entry.template} · ${entry.colour}` : entry.template;
}

/** Whether `entry` is a mockup of `template` in `colour`; no colour and `null` are the same. */
export function isMockupOf(
  entry: MediaEntry,
  template: string,
  colour: string | null,
): entry is TemplateMediaEntry {
  return isMockup(entry) && entry.template === template && (entry.colour ?? null) === colour;
}

export function isInMedia(
  media: readonly MediaEntry[],
  template: string,
  colour: string | null,
): boolean {
  return media.some((m) => isMockupOf(m, template, colour));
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
  if (!isMockup(entry)) return filePicture(fileRef(entry), size, ownerOf(owner));
  return templatePicture(entry.template, entry.colour ?? null, artwork, size, entry);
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

function filePicture(ref: string, size: PictureSize, owner: MediaOwner | null): string {
  const thumbnail = size === "tile" && mediaKind(ref) === "image";
  if (!isListingLocal(ref))
    return fileUrl("common-media", SHOP, commonMediaPath(ref), { thumbnail });
  if (owner === null) return "";
  const scope = owner.kind === "listing" ? "listings" : "listing-templates";
  return fileUrl(scope, owner.name, (owner.copies?.[ref] ?? ref).slice(2), { thumbnail });
}

/** One image of a listing's gallery at editor size: a shared photo as it is, a scene drawn
 * with the listing's design. `version` busts the cache when the design changes. */
export function galleryPicture(listing: string, version: string, entry: MediaEntry): string {
  return isMockup(entry)
    ? listingScenePreviewUrl(
        listing,
        entry.template,
        entry.colour ?? null,
        version,
        "editor",
        mediaPreviewEntry(entry),
      )
    : pictureFor(entry, null, "full", listing);
}

export function ownedTile(entry: MediaEntry, owner: MediaOwner): string {
  return pictureFor(entry, null, "tile", owner);
}

/** `entry`: the gallery entry drawn, when the picture is one; a template the locator offers
 * has none. */
export function templatePicture(
  template: string,
  colour: string | null,
  artwork: Artwork | null,
  size: PictureSize = "full",
  entry?: TemplateMediaEntry,
): string {
  if (size === "tile") return templateThumbnailUrl(template, colour);
  if (artwork === null) return templatePhotoUrl(template, colour);
  if (typeof artwork === "string" || "testDesign" in artwork) {
    return templateDesignPreviewUrl(template, artwork, colour);
  }
  const version = [artwork.version, artwork.positions?.[template]].filter(Boolean).join(".");
  return listingScenePreviewUrl(
    artwork.listing,
    template,
    colour,
    version,
    "full",
    mediaPreviewEntry(entry),
  );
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
