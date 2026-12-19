import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { StackIcon } from "@phosphor-icons/react/dist/csr/Stack";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useState } from "react";
import { MutedClip } from "../../components/MutedClip";
import { ErrorText } from "../../components/ui/ErrorText";
import { useHoverPlay } from "../../hooks/useHoverPlay";
import { useLayersShown } from "../../hooks/useLayersShown";
import {
  type Artwork,
  isMockup,
  type MediaOwner,
  mediaKind,
  mediaLabel,
  pictureFor,
  suppliesSwatch,
} from "../../media";
import type { MediaFileSummary, MediaEntry } from "../../types";
import { MAX_IMAGES, MAX_VIDEOS, canReorder } from "./mediaEdits";
import { editButtonId } from "./entryLayers";
import { entryFocus, type Focus } from "./focus";
import { PositionGlyph } from "./positions/PositionControls";
import { EmptyState } from "../../components/ui/EmptyState";

/**
 * The listing's gallery in the order Etsy will show it, reorderable by drag: the desktop's.
 * A phone lists it instead (`phone/ImagesList.tsx`), sharing the badges here.
 * Position 2 is where Etsy pins the featured video. A drop `mediaEdits` refuses
 * changes nothing, and the tile snaps back.
 */

interface Props {
  media: readonly MediaEntry[];
  scene: Artwork | null;
  swatchTemplate: string | null;
  selectedIndex: number | null;
  listing: MediaOwner | string | null;
  files: readonly MediaFileSummary[];
  onRemove: (index: number) => void;
  onReorder: (from: number, to: number) => void;
  onFocus: (focus: Focus) => void;
  positioned?: ReadonlySet<string>;
  /** How many layers each mockup has, by entry id; a tile with any shows the count. */
  layerCounts?: Readonly<Record<string, number>>;
  /** The gallery positions (from 1) an issue names: their tiles show the amber badge. */
  withIssues?: ReadonlySet<number>;
  /** A mockup tile's Edit, on hover: opens the image editor on its entry id. */
  onEdit?: (entry: string) => void;
}

export function MediaReel({
  media,
  scene,
  swatchTemplate,
  selectedIndex,
  listing,
  files,
  onRemove,
  onReorder,
  onFocus,
  positioned,
  layerCounts,
  withIssues,
  onEdit,
}: Props) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const images = media.filter((entry) => mediaKind(entry) === "image").length;
  const videos = media.length - images;

  function focusFor(entry: MediaEntry) {
    const ref = entryFocus(entry);
    if (ref.kind !== "file") {
      onFocus(ref);
      return;
    }
    const asset = files.find((a) => a.ref === entry);
    if (asset !== undefined) onFocus({ kind: "file", asset });
  }

  return (
    <div className="reel">
      <div className="flex items-baseline gap-2 flex-wrap mb-2">
        <span className="eyebrow">Listing gallery</span>
        <span className="text-xs text-ink-soft">
          {images} of {MAX_IMAGES} images
        </span>
        <span className="text-xs text-ink-soft">
          {videos} of {MAX_VIDEOS} videos
        </span>
        <span className="ml-auto text-2xs text-ink-faint">{reelHint(images)}</span>
      </div>
      <div className="reel__track">
        {media.map((entry, index) => {
          const over = dragIndex !== null && dragIndex !== index && dragOverIndex === index;
          return (
            <ReelTile
              key={`${mediaLabel(entry)}-${index}`}
              entry={entry}
              index={index}
              picture={pictureFor(entry, scene, "tile", listing)}
              suppliesSwatch={suppliesSwatch(entry, swatchTemplate)}
              positioned={isMockup(entry) && (positioned?.has(entry.template) ?? false)}
              state={[
                selectedIndex === index ? "rtile--selected" : "",
                dragIndex === index ? "rtile--dragging" : "",
                over && canReorder(media, dragIndex, index) ? "rtile--over" : "",
                over && !canReorder(media, dragIndex, index) ? "rtile--refused" : "",
              ]}
              onDragStart={() => setDragIndex(index)}
              onDragOver={() => setDragOverIndex(index)}
              onDrop={() => {
                if (dragIndex !== null) onReorder(dragIndex, index);
                setDragIndex(null);
                setDragOverIndex(null);
              }}
              onDragEnd={() => {
                setDragIndex(null);
                setDragOverIndex(null);
              }}
              onFocus={() => focusFor(entry)}
              onRemove={() => onRemove(index)}
              layerCount={entryOf(entry, (id) => layerCounts?.[id]) ?? 0}
              hasIssues={withIssues?.has(index + 1) ?? false}
              onEdit={entryOf(entry, (id) => onEdit && (() => onEdit(id)))}
            />
          );
        })}
        {media.length === 0 && (
          <EmptyState>Nothing here yet — add a mockup template from the left.</EmptyState>
        )}
      </div>
    </div>
  );
}

/** `read` of a mockup's entry id; nothing for a plain file. */
function entryOf<T>(entry: MediaEntry, read: (id: string) => T): T | undefined {
  return typeof entry === "string" || entry.id === undefined ? undefined : read(entry.id);
}

function reelHint(images: number): string {
  if (images >= MAX_IMAGES) {
    return `At Etsy's ${MAX_IMAGES}-image limit — remove one before adding another`;
  }
  return "Drag a tile to change the order Etsy shows them in";
}

interface TileProps {
  entry: MediaEntry;
  index: number;
  picture: string;
  suppliesSwatch: boolean;
  positioned: boolean;
  state: string[];
  onDragStart: () => void;
  onDragOver: () => void;
  onDrop: () => void;
  onDragEnd: () => void;
  onFocus: () => void;
  onRemove: () => void;
  layerCount: number;
  hasIssues: boolean;
  onEdit: (() => void) | undefined;
}

function ReelTile({
  entry,
  index,
  picture,
  suppliesSwatch,
  positioned,
  state,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  onFocus,
  onRemove,
  layerCount,
  hasIssues,
  onEdit,
}: TileProps) {
  const { src, failed } = useLayersShown(picture);
  const { ref: clipRef, play, rest } = useHoverPlay();
  const isVideo = mediaKind(entry) === "video";
  const label = mediaLabel(entry);
  return (
    <div
      className={["rtile group/tile", ...state].filter(Boolean).join(" ")}
      draggable
      onDragStart={(event) => {
        // Firefox starts no drag without a payload. A synthetic drag has no `dataTransfer`.
        const carried = event.dataTransfer as DataTransfer | null | undefined;
        if (carried) {
          carried.effectAllowed = "move";
          carried.setData("text/plain", label);
        }
        onDragStart();
      }}
      onDragOver={(event) => {
        event.preventDefault();
        onDragOver();
      }}
      onDrop={(event) => {
        // Left to the browser, a drop opens the dropped picture as the page.
        event.preventDefault();
        onDrop();
      }}
      onDragEnd={onDragEnd}
    >
      <div
        className="rtile__face"
        // A click, not a hover: the pointer crosses the reel on its way below,
        // and each tile it passed would start another full render.
        onClick={onFocus}
        onMouseEnter={isVideo ? play : undefined}
        onMouseLeave={isVideo ? rest : undefined}
      >
        {isVideo ? (
          <>
            <MutedClip src={picture} clipRef={clipRef} label={label} />
            <span className="rtile__play" aria-hidden="true">
              ▶
            </span>
          </>
        ) : (
          <img src={src} alt={label} loading="lazy" decoding="async" draggable={false} />
        )}
        <span className="rtile__pos">{index + 1}</span>
        {suppliesSwatch && (
          <span className="rtile__swatch" title="Supplies this colour's Etsy swatch">
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 2l10 10-10 10L2 12z" />
            </svg>
          </span>
        )}
        {positioned && (
          <span
            className="absolute right-[5px] bottom-[28px] grid h-[19px] w-[19px] place-items-center rounded-[50%] bg-bg text-accent-700 [box-shadow:var(--shadow-sm)]"
            title="This listing positions the design on this template"
          >
            <PositionGlyph />
          </span>
        )}
        <span
          className="absolute bottom-[5px] right-[5px] size-[19px] rounded-sm [background:color-mix(in_srgb,_var(--color-neutral-900)_78%,_transparent)] text-bg text-sm leading-none flex items-center justify-center cursor-pointer"
          role="button"
          aria-label={`Remove ${label}`}
          // The × sits inside the face, which points the preview at it -- so
          // removing a tile must not also preview the one that slid into its
          // place.
          onClick={(event) => {
            event.stopPropagation();
            onRemove();
          }}
        >
          ×
        </span>
        <TileBadges layerCount={layerCount} hasIssues={hasIssues} />
        {onEdit !== undefined && (
          <button
            type="button"
            className="absolute top-[28px] left-1/2 inline-flex -translate-x-1/2 items-center gap-[3px] rounded-sm bg-bg px-[7px] py-[3px] text-2xs font-semibold text-text opacity-0 [box-shadow:var(--shadow-sm)] group-hover/tile:opacity-100 focus-visible:opacity-100"
            id={entryOf(entry, editButtonId)}
            aria-label={`Edit ${label}`}
            onClick={(event) => {
              event.stopPropagation();
              onEdit();
            }}
          >
            <PencilSimpleIcon aria-hidden="true" />
            Edit
          </button>
        )}
        {index === 0 && <span className="rtile__first">Etsy thumbnail</span>}
        {index === 1 && isVideo && (
          <span className="rtile__first rtile__first--featured">Featured · shown 2nd</span>
        )}
      </div>
      <span className="block mt-[4px] text-2xs leading-[1.25] text-center text-ink-soft">
        {label}
      </span>
      {failed && <ErrorText className="text-center">Layers failed to render</ErrorText>}
    </div>
  );
}

/** Top right of a mockup tile: how many layers it draws (screen 01), and amber when one of
 * them has a problem that blocks deploy. */
export function TileBadges({ layerCount, hasIssues }: { layerCount: number; hasIssues: boolean }) {
  if (layerCount === 0 && !hasIssues) return null;
  const pill =
    "inline-flex h-[19px] items-center gap-[2px] rounded-full px-[5px] text-2xs font-semibold leading-none [box-shadow:var(--shadow-sm)]";
  return (
    <span className="absolute top-[5px] right-[5px] flex gap-[3px]">
      {hasIssues && (
        <span className={`${pill} bg-warning text-warning-ink`} title="Has problems to fix">
          <WarningIcon size={11} weight="bold" aria-hidden="true" />
        </span>
      )}
      {layerCount > 0 && (
        <span
          className={`${pill} bg-bg text-ink-soft`}
          title={`${layerCount} ${layerCount === 1 ? "layer" : "layers"}`}
        >
          <StackIcon size={11} aria-hidden="true" />
          {layerCount}
        </span>
      )}
    </span>
  );
}
