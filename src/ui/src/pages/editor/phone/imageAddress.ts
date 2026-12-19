import { useState } from "react";
import type { MediaEntry } from "../../../types";
import type { ImagePageRoute } from "../useImageEditorRoute";

/**
 * The last part of an image page's address (plan P6): the entry's id, or `@` and its gallery
 * position for an image with none (a file, the video, a mockup not saved yet). No entry id can
 * start with `@`: ids are `[a-z0-9-]`.
 */
export function imageKey(media: readonly MediaEntry[], index: number): string {
  const entry = media[index];
  return typeof entry === "object" && entry.id !== undefined ? entry.id : `@${index + 1}`;
}

/**
 * The key of the screen that adds an image from `template` (an image page's address, so Back
 * works): `+` and the template's name. No image key starts with `+`.
 */
export function addKey(template: string): string {
  return `+${template}`;
}

/** The template an add screen's key adds from, or `null` for an image's key. */
export function addedTemplate(key: string | undefined): string | null {
  return key?.startsWith("+") === true ? key.slice(1) : null;
}

/** The gallery index an image page's key names, or `null` for an image no longer there. */
export function imageIndex(media: readonly MediaEntry[], key: string | undefined): number | null {
  if (key === undefined) return null;
  if (key.startsWith("@")) {
    const index = Number(key.slice(1)) - 1;
    return Number.isInteger(index) && media[index] !== undefined ? index : null;
  }
  const index = media.findIndex((entry) => typeof entry === "object" && entry.id === key);
  return index === -1 ? null : index;
}

/** The key of `entry` in the gallery a move patched: a key by position changes with it. */
export function movedKey(patch: Record<string, unknown>, entry: MediaEntry): string | undefined {
  const media = patch.media as MediaEntry[] | undefined;
  const at = media?.indexOf(entry) ?? -1;
  return media === undefined || at === -1 ? undefined : imageKey(media, at);
}

/** `route`, or for an editor with no image addresses (a listing template, a listing not saved
 * yet) the page held as state. */
export function useImagePage(route: ImagePageRoute | undefined): ImagePageRoute {
  const [key, setKey] = useState<string>();
  return route ?? { key, open: setKey, close: () => setKey(undefined) };
}
