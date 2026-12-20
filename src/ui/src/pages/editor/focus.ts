import { namesColour } from "../../mockups/templateColours";
import {
  type Artwork,
  isCanvas,
  isMockup,
  type MediaOwner,
  mediaKind,
  mediaLabel,
  pictureFor,
  refName,
  scenePath,
  templatePicture,
} from "../../media";
import type {
  Issue,
  MediaEntry,
  MediaFileSummary,
  ListingDetail,
  TemplateSummary,
} from "../../types";

/**
 * What the Listing Images tab's preview pane is pointing at. Not a
 * `MediaEntry`: the locator can point the preview at something the listing has
 * not taken yet.
 */

/** A template's `null` colour is its fixed scene, as every `multiple`/`single` template's is. */
export type Focus =
  | { kind: "template"; template: string; colour: string | null; entry?: string }
  | { kind: "file"; asset: MediaFileSummary }
  | CanvasFocus;

/** A canvas image of the gallery, by its entry id: only the gallery offers one. */
export interface CanvasFocus {
  kind: "canvas";
  entry: string;
}

export type FocusRef =
  | { kind: "template"; template: string; colour: string | null; entry?: string }
  | { kind: "file"; ref: string }
  | CanvasFocus;

export function focusRef(focus: Focus): FocusRef {
  return focus.kind === "file" ? { kind: "file", ref: focus.asset.ref } : focus;
}

export function isFocusRef(value: unknown): value is FocusRef {
  if (typeof value !== "object" || value === null) return false;
  const ref = value as Record<string, unknown>;
  if (ref.kind === "file") return typeof ref.ref === "string";
  if (ref.kind === "canvas") return typeof ref.entry === "string";
  return (
    ref.kind === "template" &&
    typeof ref.template === "string" &&
    (ref.colour === null || typeof ref.colour === "string")
  );
}

export function restoreFocus(
  ref: FocusRef | null,
  templates: readonly TemplateSummary[],
  files: readonly MediaFileSummary[],
): Focus | null {
  if (ref === null) return null;
  if (ref.kind === "canvas") return ref;
  if (ref.kind === "file") {
    const asset = files.find((file) => file.ref === ref.ref);
    return asset === undefined ? null : { kind: "file", asset };
  }
  const summary = templates.find((template) => template.name === ref.template);
  if (summary === undefined) return null;
  return ref.colour === null || hasColour(summary, ref.colour) ? ref : null;
}

/** Whether a template has a photo for the listing's bare colour slug. A vendor pack lists each
 * photo's whole stem as its colour (`{pack}-{colour}`, the pack's name not always the template's
 * after a rename), so a colour is there when a stem ends in its segments, as the server finds
 * the photo (`namesColour`). */
function hasColour(summary: TemplateSummary, colour: string): boolean {
  return summary.colours.some((stem) => namesColour(stem, colour));
}

export function firstFocus(
  media: readonly MediaEntry[],
  templates: readonly TemplateSummary[],
  files: readonly MediaFileSummary[],
): Focus | null {
  const first = media[0];
  if (first === undefined) return null;
  return restoreFocus(entryFocus(first), templates, files);
}

/** What pointing at one gallery entry focuses. */
export function entryFocus(entry: MediaEntry): FocusRef {
  if (typeof entry === "string") return { kind: "file", ref: entry };
  if (isCanvas(entry)) return { kind: "canvas", entry: entry.id };
  return {
    kind: "template",
    template: entry.template,
    colour: entry.colour ?? null,
    ...(entry.id ? { entry: entry.id } : {}),
  };
}

/** `focus`, unless it is a canvas the gallery no longer has. */
export function stillThere<F extends Focus | FocusRef>(
  focus: F | null,
  media: readonly MediaEntry[],
): F | null {
  if (focus?.kind !== "canvas") return focus;
  return media.some((entry) => isCanvas(entry) && entry.id === focus.entry) ? focus : null;
}

export interface FocusView {
  title: string;
  path: string;
  picture: string;
  kind: "image" | "video";
  notes: Pick<Issue, "severity" | "message">[];
  /** Null for something the locator offers that the listing has not taken. */
  reelIndex: number | null;
}

function found(index: number): number | null {
  return index >= 0 ? index : null;
}

export function viewFocus(
  focus: Focus,
  detail: ListingDetail,
  templates: readonly TemplateSummary[],
  scene: Artwork | null,
  owner: MediaOwner | string | null = detail.name || null,
): FocusView {
  if (focus.kind === "file") {
    const ref = focus.asset.ref;
    return {
      title: refName(ref),
      path: focus.asset.file,
      picture: pictureFor(ref, scene, "full", owner),
      kind: mediaKind(ref),
      // `check_videos` places each of its issues at the ref it is about.
      notes: detail.issues.filter((issue) => issue.where === `Listing Images › ${ref}`),
      reelIndex: found(detail.media.indexOf(focus.asset.ref)),
    };
  }
  if (focus.kind === "canvas") return canvasView(focus, detail, scene);
  const summary = templates.find((t) => t.name === focus.template);
  const reelIndex = found(
    detail.media.findIndex(
      (entry) =>
        isMockup(entry) &&
        entry.template === focus.template &&
        (entry.colour ?? null) === focus.colour &&
        (focus.entry === undefined || entry.id === focus.entry),
    ),
  );
  const entry = reelIndex === null ? undefined : detail.media[reelIndex];
  return {
    title: mediaLabel({ template: focus.template, colour: focus.colour }),
    path: scenePath(summary, focus.template, focus.colour),
    picture: templatePicture(
      focus.template,
      focus.colour,
      scene,
      "full",
      isMockup(entry) ? entry : undefined,
    ),
    kind: "image",
    notes: [],
    reelIndex,
  };
}

function canvasView(focus: CanvasFocus, detail: ListingDetail, scene: Artwork | null): FocusView {
  const reelIndex = detail.media.findIndex((entry) => isCanvas(entry) && entry.id === focus.entry);
  const entry = detail.media[reelIndex];
  return {
    title: entry === undefined ? "Canvas" : mediaLabel(entry),
    path: "",
    picture: entry === undefined ? "" : pictureFor(entry, scene, "full"),
    kind: "image",
    notes: [],
    reelIndex: found(reelIndex),
  };
}
