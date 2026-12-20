import { templateDesignPreviewUrl, templatePhotoUrl, templateThumbnailUrl } from "./api/calibrator";
import { fileUrl, SHOP } from "./api/files";
import { listingCanvasPreviewUrl, listingScenePreviewUrl } from "./api/listings";
import type {
  CanvasMediaEntry,
  ListingDetail,
  MediaEntry,
  TemplateMediaEntry,
  TemplateSummary,
} from "./types";

/** The domain questions about a `media:` entry (its name, kind, picture and
 * source file), layered over the api modules' one-per-endpoint URL builders. */

export type PictureSize = "tile" | "editor" | "full";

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

/** A listing as the server last answered it. Its `picture_versions` are of the saved gallery, so
 * no picture is asked for ahead of the save it shows, whatever the page has edited since. */
export type SavedGallery = Pick<ListingDetail, "name" | "picture_versions">;

/** A saved listing's scenes: its gallery's, and those of the mockups it could still add. */
export interface SceneSource {
  listing: string;
  /** The design's version, for a scene that is not in the saved gallery. */
  version: string;
  /** Each template's saved-position signature, for the same scenes. */
  positions?: Readonly<Record<string, string>>;
  gallery?: SavedGallery;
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

/** A gallery entry drawn on a mockup's photo, as opposed to a file or a canvas. */
export function isMockup(entry: MediaEntry | undefined): entry is TemplateMediaEntry {
  return typeof entry === "object" && "template" in entry;
}

export function isCanvas(entry: MediaEntry | undefined): entry is CanvasMediaEntry {
  return typeof entry === "object" && "canvas" in entry;
}

export function mediaLabel(entry: MediaEntry): string {
  if (typeof entry === "string") return refName(entry);
  // `canvas`, `canvas-2`, ... read as Canvas, Canvas 2, ...
  if (isCanvas(entry)) return entry.id.replace(/^canvas-?/, "Canvas ").trim();
  return entry.colour ? `${entry.template} · ${entry.colour}` : entry.template;
}

/** Whether this entry's photo is the Etsy swatch of its colour: a coloured mockup of the
 * listing's swatch template. */
export function suppliesSwatch(entry: MediaEntry, swatchTemplate: string | null): boolean {
  return (
    isMockup(entry) &&
    swatchTemplate !== null &&
    entry.template === swatchTemplate &&
    entry.colour !== null
  );
}

/** How many of the gallery's images come from `template`. */
export function templateEntries(media: readonly MediaEntry[], template: string): number {
  return media.filter((m) => isMockup(m) && m.template === template).length;
}

export function isInMedia(
  media: readonly MediaEntry[],
  template: string,
  colour: string | null,
): boolean {
  return media.some((m) => isMockup(m) && m.template === template && (m.colour ?? null) === colour);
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
  if (isCanvas(entry)) {
    const gallery = isSceneSource(artwork) ? artwork.gallery : undefined;
    const name = gallery?.name ?? ownerOf(owner)?.name ?? "";
    return gallery === undefined || name === "" ? "" : galleryPicture(gallery, entry, { size });
  }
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
  const isImage = mediaKind(ref) === "image";
  const thumbnail = size === "tile" && isImage;
  const editor = size === "editor" && isImage;
  if (!isListingLocal(ref))
    return fileUrl("common-media", SHOP, commonMediaPath(ref), { thumbnail, editor });
  if (owner === null) return "";
  const scope = owner.kind === "listing" ? "listings" : "listing-templates";
  return fileUrl(scope, owner.name, (owner.copies?.[ref] ?? ref).slice(2), { thumbnail, editor });
}

/** The picture of one entry of a saved listing's gallery, with its layers unless `layers` is
 * false. The address changes with anything the picture shows and with nothing else. */
export function galleryPicture(
  saved: SavedGallery,
  entry: MediaEntry,
  { size = "editor", layers = true }: { size?: "tile" | "editor" | "full"; layers?: boolean } = {},
): string {
  if (typeof entry === "string") return pictureFor(entry, null, size, saved.name);
  const versions = entry.id === undefined ? undefined : saved.picture_versions[entry.id];
  const layered = layers ? versions?.layered : null;
  if (isCanvas(entry))
    // A canvas is only its layers: without them it is the blank canvas.
    return listingCanvasPreviewUrl(
      saved.name,
      entry.id,
      layered ?? versions?.scene ?? "",
      size,
      layers,
    );
  return listingScenePreviewUrl(
    saved.name,
    entry.template,
    entry.colour ?? null,
    layered ?? versions?.scene ?? "",
    size,
    // The server refuses an entry it hasn't saved.
    versions === undefined ? null : (entry.id ?? null),
    Boolean(layered),
  );
}

export function ownedTile(entry: MediaEntry, owner: MediaOwner): string {
  return pictureFor(entry, null, "tile", owner);
}

export function templatePicture(
  template: string,
  colour: string | null,
  artwork: Artwork | null,
  size: PictureSize = "full",
  entry?: TemplateMediaEntry,
): string {
  const gallery = isSceneSource(artwork) ? artwork.gallery : undefined;
  if (gallery !== undefined && entry?.id !== undefined && entry.id in gallery.picture_versions)
    return galleryPicture(gallery, entry, { size });
  if (size === "tile") return templateThumbnailUrl(template, colour);
  if (artwork === null) return templatePhotoUrl(template, colour);
  if (!isSceneSource(artwork))
    return templateDesignPreviewUrl(
      template,
      artwork,
      colour,
      size === "editor" ? "editor" : "full",
    );
  const version = [artwork.version, artwork.positions?.[template]].filter(Boolean).join(".");
  return listingScenePreviewUrl(
    artwork.listing,
    template,
    colour,
    version,
    size === "editor" ? "editor" : "full",
  );
}

function isSceneSource(artwork: Artwork | null): artwork is SceneSource {
  return typeof artwork === "object" && artwork !== null && "listing" in artwork;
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
