import type { LightboxItem } from "../../components/Lightbox";
import {
  type Artwork,
  type MediaOwner,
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
  detail: ListingDetail,
  saved: Positions | null | undefined,
): SceneSource | null {
  const signatures = Object.fromEntries(
    Object.entries(saved ?? {}).map(([template, entry]) => [template, positionSignature(entry)]),
  );
  const design = detail.kind === "custom" ? "per-order" : detail.design_content_hash;
  const source = sceneSource(detail.name, design, signatures);
  return source && { ...source, gallery: detail };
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
 * item as the Lightbox shows it. The Listing images tab and the phone's hero both read it.
 */
export function useGallery(
  detail: ListingDetail,
  artwork: Artwork | null | undefined,
  owner: MediaOwner | null | undefined,
) {
  const listing = mediaOwner(owner, detail.name);
  const saved = useSavedPositions(detail);
  const scene: Artwork | null = artwork !== undefined ? artwork : listingScene(detail, saved);
  const ids = galleryIds(detail.media);
  const items: LightboxItem[] = detail.media.map((entry, index) => {
    const kind = mediaKind(entry);
    return {
      id: ids[index] as string,
      label: mediaLabel(entry),
      url: pictureFor(entry, scene, "editor", listing),
      fullUrl: pictureFor(entry, scene, "full", listing),
      ...(kind === "image" ? { placeholderUrl: pictureFor(entry, scene, "tile", listing) } : {}),
      kind,
    };
  });
  return { listing, saved, scene, items };
}
