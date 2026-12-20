import { isInMedia, isMockup, mediaKind, missingColours, suppliesSwatch } from "../../media";
import type { Sample } from "../../api/samples";
import type { CanvasMediaEntry, ListingDetail, MediaEntry, TemplateMediaEntry } from "../../types";
import { defaultSample, type SampleChoice } from "./gallerySamples";

/**
 * Pure patch builders for a listing's images: each returns the patch to send,
 * or `null` when there is nothing to change.
 */

export interface MediaState {
  media: readonly MediaEntry[];
  colors: readonly string[];
  etsy: { variation_images?: string | null };
  /** What a mockup added now prints, on a custom listing: `defaultSample`. */
  newSample?: SampleChoice | null;
}

/** Etsy's ceiling on listing images, apart from videos; mirrors `config/media.py`'s `MAX_IMAGES`. */
export const MAX_IMAGES = 20;

/** Etsy's ceiling on listing videos, `config/media.py`'s `MAX_VIDEOS`. */
export const MAX_VIDEOS = 2;

export function roomLeft(media: readonly MediaEntry[]): number {
  return Math.max(0, MAX_IMAGES - count(media, "image"));
}

type Patch = Record<string, unknown>;

export function toggleEntry(
  detail: MediaState,
  template: string,
  colour: string | null,
): Patch | null {
  if (isInMedia(detail.media, template, colour)) {
    return settled(
      detail.media.filter(
        (m) => !isMockup(m) || m.template !== template || (m.colour ?? null) !== colour,
      ),
    );
  }
  if (roomLeft(detail.media) === 0) return null;
  return { media: [...detail.media, newEntry(detail, template, colour)] };
}

/** One image of `template` in `colour` at the end of the gallery, which a phone's add screen
 * adds; unlike `toggleEntry` it never removes the one already there. */
export function addEntry(
  detail: MediaState,
  template: string,
  colour: string | null,
): Patch | null {
  if (isInMedia(detail.media, template, colour) || roomLeft(detail.media) === 0) return null;
  return { media: [...detail.media, newEntry(detail, template, colour)] };
}

/** The mockup at `index` in another colour of its template, in the same place and keeping its id,
 * so its layers and its page stay its own. `null` for a colour the template already has an image
 * in: the gallery holds one image per template and colour. */
export function recolour(detail: MediaState, index: number, colour: string): Patch | null {
  const entry = detail.media[index];
  if (!isMockup(entry) || (entry.colour ?? null) === colour) return null;
  if (isInMedia(detail.media, entry.template, colour)) return null;
  return { media: detail.media.map((m, i) => (i === index ? { ...entry, colour } : m)) };
}

/** The colours `template` already has an image in, besides `except`. */
export function takenColours(
  media: readonly MediaEntry[],
  template: string,
  except: string | null,
): string[] {
  return media.flatMap((entry) =>
    isMockup(entry) && entry.template === template && entry.colour && entry.colour !== except
      ? [entry.colour]
      : [],
  );
}

function newEntry(detail: MediaState, template: string, colour: string | null): TemplateMediaEntry {
  const sample = detail.newSample ?? null;
  return sample === null ? { template, colour } : { template, colour, sample };
}

/** A blank square canvas at the end of the gallery, for the image editor to draw on. Its id is
 * `canvas`, then `canvas-2` and so on, as `config/media.py`'s `new_canvas_id` gives one. */
export function addCanvas(detail: MediaState): Patch | null {
  if (roomLeft(detail.media) === 0) return null;
  const taken = new Set(
    detail.media.flatMap((m) => (typeof m === "string" || m.id === undefined ? [] : [m.id])),
  );
  let n = 1;
  while (taken.has(n === 1 ? "canvas" : `canvas-${n}`)) n += 1;
  const id = n === 1 ? "canvas" : `canvas-${n}`;
  const canvas: CanvasMediaEntry = { id, canvas: "square" };
  return { media: [...detail.media, canvas] };
}

export function toggleFile(detail: MediaState, ref: string): Patch | null {
  if (detail.media.includes(ref)) {
    return settled(detail.media.filter((m) => m !== ref));
  }
  if (mediaKind(ref) === "image") {
    if (roomLeft(detail.media) === 0) return null;
    return { media: [...detail.media, ref] };
  }
  const videos = count(detail.media, "video");
  if (videos >= MAX_VIDEOS || count(detail.media, "image") === 0) return null;
  if (videos > 0) return { media: [...detail.media, ref] };
  return { media: [...detail.media.slice(0, 1), ref, ...detail.media.slice(1)] };
}

export function addEveryMissingColour(detail: MediaState, template: string): Patch | null {
  const additions = entriesForMissing(detail, template);
  if (additions.length === 0) return null;
  return { media: [...detail.media, ...additions] };
}

export function toggleSwatchSource(detail: MediaState, template: string): Patch {
  if (detail.etsy.variation_images === template) {
    return { etsy: { variation_images: null } };
  }
  return {
    media: [...detail.media, ...entriesForMissing(detail, template)],
    etsy: { variation_images: template },
  };
}

/** The phone's swatch picker's pick: `template` becomes the swatch template, with a photo for every
 * colour it lacks. The old template's swatch photos go, apart from any with layers, which stay as
 * ordinary images: removing them would lose the seller's work. `null` when it is already the
 * template, or when its photos would not fit under Etsy's image limit (`swatchFit`). */
export function chooseSwatchTemplate(detail: MediaState, template: string): Patch | null {
  if (detail.etsy.variation_images === template) return null;
  const fit = swatchFit(detail, template);
  if (fit.needs > fit.left) return null;
  const kept = settleGallery(withoutOldSwatches(detail)) ?? [];
  const additions = entriesForMissing({ ...detail, media: kept }, template);
  return { media: [...kept, ...additions], etsy: { variation_images: template } };
}

/** The places `template`'s missing colours need, and the places left once the old template's
 * swatch photos have gone. */
export function swatchFit(detail: MediaState, template: string): { needs: number; left: number } {
  const kept = withoutOldSwatches(detail);
  return {
    needs: missingColours(kept, detail.colors, template).length,
    left: roomLeft(kept),
  };
}

/** Swatches off: the photos stay, as ordinary images. */
export function turnOffSwatches(detail: MediaState): Patch | null {
  return detail.etsy.variation_images ? { etsy: { variation_images: null } } : null;
}

function withoutOldSwatches(detail: MediaState): MediaEntry[] {
  const old = detail.etsy.variation_images ?? null;
  return detail.media.filter(
    (entry) => !suppliesSwatch(entry, old) || (isMockup(entry) && Boolean(entry.layers)),
  );
}

export function removeAt(detail: MediaState, index: number): Patch | null {
  return settled(detail.media.filter((_, i) => i !== index));
}

export function reorder(detail: MediaState, from: number, to: number): Patch | null {
  const next = moved(detail.media, from, to);
  return next === null ? null : { media: next };
}

export function canReorder(media: readonly MediaEntry[], from: number, to: number): boolean {
  return moved(media, from, to) !== null;
}

/** The gallery after moving `from` to `to`, or `null` when the move is refused. */
export function moved(media: readonly MediaEntry[], from: number, to: number): MediaEntry[] | null {
  return movedOrder(media, from, to)?.map((index) => media[index] as MediaEntry) ?? null;
}

/** `moved` as each entry's index before the move (`[2, 0, 1]`), or `null` when the move is
 * refused. By position, so a file the gallery holds twice keeps its own place. */
export function movedOrder(
  media: readonly MediaEntry[],
  from: number,
  to: number,
): number[] | null {
  const entry = media[from];
  if (from === to || entry === undefined) return null;
  const featured = media[1];
  const pinned =
    featured !== undefined && mediaKind(featured) === "video" && mediaKind(entry) === "image";
  const order = media.map((_, index) => index);
  const next =
    !pinned || to === 1 ? spliced(order, from, to) : movedAroundFeaturedVideo(order, from, to);
  return fitsGallery(next.map((index) => media[index] as MediaEntry)) ? next : null;
}

function movedAroundFeaturedVideo(order: readonly number[], from: number, to: number): number[] {
  const rest = order.filter((_, i) => i !== 1);
  const shift = (i: number) => (i > 1 ? i - 1 : i);
  const [thumbnail, ...after] = spliced(rest, shift(from), shift(to));
  return [thumbnail as number, order[1] as number, ...after];
}

function spliced(order: readonly number[], from: number, to: number): number[] {
  const next = [...order];
  const [index] = next.splice(from, 1);
  next.splice(to, 0, index as number);
  return next;
}

/** `config/listing.py`'s `_check_gallery`, order rules only: a move changes no count. */
function fitsGallery(media: readonly MediaEntry[]): boolean {
  if (media.length > 0 && mediaKind(media[0] as MediaEntry) === "video") return false;
  if (count(media, "video") === 0) return true;
  return media[1] !== undefined && mediaKind(media[1]) === "video";
}

function entriesForMissing(detail: MediaState, template: string): TemplateMediaEntry[] {
  return missingColours(detail.media, detail.colors, template)
    .slice(0, roomLeft(detail.media))
    .map((colour) => newEntry(detail, template, colour));
}

function count(media: readonly MediaEntry[], kind: "image" | "video"): number {
  return media.filter((m) => mediaKind(m) === kind).length;
}

export function settleGallery(media: readonly MediaEntry[]): MediaEntry[] | null {
  const firstVideo = media.findIndex((m) => mediaKind(m) === "video");
  if (firstVideo === -1) return [...media];
  const firstImage = media.findIndex((m) => mediaKind(m) === "image");
  if (firstImage === -1) return null;
  const thumbnail = media[firstImage] as MediaEntry;
  const rest = media.filter((_, i) => i !== firstImage);
  const featured = rest.findIndex((m) => mediaKind(m) === "video");
  const video = rest[featured] as MediaEntry;
  return [thumbnail, video, ...rest.filter((_, i) => i !== featured)];
}

function settled(media: readonly MediaEntry[]): Patch | null {
  const next = settleGallery(media);
  return next === null ? null : { media: next };
}

/**
 * The gallery's edits bound to one listing: each applies its rule above to the listing as it is
 * and hands the change to `update`, a rule's `null` changing nothing. The desktop's locator and
 * reel and the phone's list, image page and template card all take this one object.
 */
export type GalleryEdits = ReturnType<typeof galleryEdits>;

/** `detail`'s gallery edits. A custom listing's new mockups print its newest proof
 * (`defaultSample`) of `samples`, once they load. */
export function galleryEdits(
  detail: ListingDetail,
  samples: readonly Sample[] | null | undefined,
  update: (patch: Record<string, unknown>) => void,
  flush: () => void = () => undefined,
) {
  const state: MediaState = {
    ...detail,
    newSample: detail.kind === "custom" ? defaultSample(samples ?? null) : null,
  };
  const apply = (patch: Patch | null) => {
    if (patch !== null) update(patch);
  };
  return {
    toggleTemplate: (template: string, colour: string | null) =>
      apply(toggleEntry(state, template, colour)),
    addMissingColours: (template: string) => apply(addEveryMissingColour(state, template)),
    toggleSwatchSource: (template: string) => apply(toggleSwatchSource(state, template)),
    chooseSwatch: (template: string) => apply(chooseSwatchTemplate(state, template)),
    turnOffSwatches: () => apply(turnOffSwatches(state)),
    addEntry: (template: string, colour: string | null) => apply(addEntry(state, template, colour)),
    recolour: (index: number, colour: string) => apply(recolour(state, index, colour)),
    removeAt: (index: number) => apply(removeAt(state, index)),
    reorder: (from: number, to: number) => apply(reorder(state, from, to)),
    toggleFile: (ref: string) => apply(toggleFile(state, ref)),
    addCanvas: () => apply(addCanvas(state)),
    // Any other change to the listing, such as a mockup's sample, and settling it.
    update,
    flush,
  };
}
