import { useMemo } from "react";
import type { LightboxItem } from "../../components/Lightbox";
import {
  type Artwork,
  type MediaOwner,
  type SavedGallery,
  type SceneSource,
  mediaKind,
  mediaLabel,
  pictureFor,
  sceneSource,
} from "../../media";
import type { ListingDetail, MediaEntry } from "../../types";
import { type Positions, positionSignature } from "./positions/document";
import { useSavedPositions } from "./positions/usePositioning";

function mediaOwner(owner: MediaOwner | null | undefined, name: string): MediaOwner | null {
  if (owner !== undefined) return owner;
  return name ? { kind: "listing", name } : null;
}

/** A custom listing has no design file: outside the gallery its scenes print nothing. */
function listingScene(
  {
    name,
    kind,
    design_content_hash,
    picture_versions,
  }: SavedGallery & {
    kind: ListingDetail["kind"];
    design_content_hash: string | null | undefined;
  },
  saved: Positions | null | undefined,
): SceneSource | null {
  const signatures = Object.fromEntries(
    Object.entries(saved ?? {}).map(([template, entry]) => [template, positionSignature(entry)]),
  );
  const design = kind === "custom" ? "per-order" : design_content_hash;
  const source = sceneSource(name, design, signatures);
  return source && { ...source, gallery: { name, picture_versions } };
}

/**
 * Each gallery picture's Lightbox id, which follows the picture through a reorder: its entry's id,
 * else its file, else (a mockup not saved yet) its template and colour. A repeat gets ` #2`, ...
 * Returning from an image's page finds the picture by it (plan P8).
 */
export function galleryIds(media: readonly MediaEntry[]): string[] {
  const seen = new Map<string, number>();
  return media.map((entry) => {
    const base = typeof entry === "string" ? entry : (entry.id ?? mediaLabel(entry));
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return count === 1 ? base : `${base} #${count}`;
  });
}

/**
 * A listing's gallery as pictures: whose files they are (`listing`), what its mockups print
 * (`scene`: `artwork` when the caller gives one, as the listing-template editor does) and each
 * item as the Lightbox shows it. The editor's shell builds it once for the Listing images tab and
 * the phone's hero; it is worked out again only when the gallery, its saved pictures or what its
 * mockups print change, so an edit elsewhere in the listing keeps the same items.
 */
export function useGallery(
  detail: ListingDetail,
  artwork: Artwork | null | undefined,
  owner: MediaOwner | null | undefined,
): Gallery {
  const { name, kind, design_content_hash, picture_versions, media } = detail;
  const listing = useMemo(() => mediaOwner(owner, name), [owner, name]);
  const saved = useSavedPositions(detail);
  const scene = useMemo(
    () =>
      artwork !== undefined
        ? artwork
        : listingScene({ name, kind, design_content_hash, picture_versions }, saved),
    [artwork, name, kind, design_content_hash, picture_versions, saved],
  );
  const items = useMemo(() => {
    const ids = galleryIds(media);
    return media.map((entry, index): LightboxItem => {
      const shown = mediaKind(entry);
      return {
        id: ids[index] as string,
        label: mediaLabel(entry),
        url: pictureFor(entry, scene, "editor", listing),
        fullUrl: pictureFor(entry, scene, "full", listing),
        ...(shown === "image" ? { placeholderUrl: pictureFor(entry, scene, "tile", listing) } : {}),
        kind: shown,
      };
    });
  }, [media, scene, listing]);
  return { listing, saved, scene, items };
}

export interface Gallery {
  listing: MediaOwner | null;
  saved: Positions | null | undefined;
  scene: Artwork | null;
  items: LightboxItem[];
}
