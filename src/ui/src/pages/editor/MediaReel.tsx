import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { SlidersHorizontalIcon } from "@phosphor-icons/react/dist/csr/SlidersHorizontal";
import { StackIcon } from "@phosphor-icons/react/dist/csr/Stack";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useEffect, useState } from "react";
import { MutedClip } from "../../components/MutedClip";
import { ErrorText } from "../../components/ui/ErrorText";
import { useHoverPlay } from "../../hooks/useHoverPlay";
import { useLayersShown } from "../../hooks/useLayersShown";
import { useIsPhone } from "../../phone/usePhone";
import { type Artwork, type MediaOwner, mediaKind, mediaLabel, pictureFor } from "../../media";
import type { MediaFileSummary, MediaEntry } from "../../types";
import { MAX_IMAGES, MAX_VIDEOS, canReorder } from "./mediaEdits";
import { editButtonId } from "./entryLayers";
import type { Focus } from "./focus";
import { PositionGlyph } from "./positions/PositionControls";
import { EmptyState } from "../../components/ui/EmptyState";

/**
 * The listing's gallery in the order Etsy will show it, reorderable by drag.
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
  onAdd?: () => void;
  onView?: (index: number) => void;
  onDeselect?: () => void;
  onAdjust?: () => void;
  /** How many layers each mockup has, by entry id; a tile with any shows the count. */
  layerCounts?: Readonly<Record<string, number>>;
  /** The gallery positions (from 1) an issue names: their tiles show the amber badge. */
  withIssues?: ReadonlySet<number>;
  /** A mockup tile's Edit, on hover: opens the image editor on its entry id. */
  onEdit?: (entry: string) => void;
  /** Opens a phone's Values sheet on an image that has values to change. */
  valuesOf?: (entry: MediaEntry) => (() => void) | undefined;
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
  onAdd,
  onView,
  onDeselect,
  onAdjust,
  layerCounts,
  withIssues,
  onEdit,
  valuesOf,
}: Props) {
  const phone = useIsPhone();
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const images = media.filter((entry) => mediaKind(entry) === "image").length;
  const videos = media.length - images;

  function focusFor(entry: MediaEntry) {
    if (typeof entry !== "string") {
      onFocus({
        kind: "template",
        template: entry.template,
        colour: entry.colour ?? null,
        ...(entry.id ? { entry: entry.id } : {}),
      });
      return;
    }
    const asset = files.find((a) => a.ref === entry);
    if (asset !== undefined) onFocus({ kind: "file", asset });
  }

  return (
    <div className="reel">
      <div className="flex items-baseline gap-2 flex-wrap mb-2 phone:items-center">
        <span className="eyebrow">Listing gallery</span>
        <span className="text-xs text-ink-soft">
          {images} of {MAX_IMAGES} images
        </span>
        <span className="text-xs text-ink-soft">
          {videos} of {MAX_VIDEOS} videos
        </span>
        <span className="ml-auto text-2xs text-ink-faint phone:[flex-basis:100%] phone:[order:5]">
          {reelHint(images, phone)}
        </span>
        {onAdd !== undefined && (
          <button
            type="button"
            className="btn btn-primary phone:ml-auto phone:min-h-[40px]"
            onClick={onAdd}
          >
            <PlusIcon weight="bold" aria-hidden="true" />
            Add media
          </button>
        )}
      </div>
      <div className="reel__track phone:[&_.rtile]:w-[calc((100%-2*var(--space-2))/3)]">
        {media.map((entry, index) => {
          const over = dragIndex !== null && dragIndex !== index && dragOverIndex === index;
          return (
            <ReelTile
              key={`${mediaLabel(entry)}-${index}`}
              entry={entry}
              index={index}
              picture={pictureFor(entry, scene, "tile", listing)}
              suppliesSwatch={
                typeof entry !== "string" &&
                swatchTemplate !== null &&
                entry.template === swatchTemplate &&
                entry.colour !== null
              }
              positioned={typeof entry !== "string" && (positioned?.has(entry.template) ?? false)}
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
              onFocus={() =>
                selectedIndex === index && onDeselect !== undefined ? onDeselect() : focusFor(entry)
              }
              onRemove={() => onRemove(index)}
              layerCount={entryOf(entry, (id) => layerCounts?.[id]) ?? 0}
              hasIssues={withIssues?.has(index + 1) ?? false}
              onValues={valuesOf?.(entry)}
              onEdit={phone ? undefined : entryOf(entry, (id) => onEdit && (() => onEdit(id)))}
            />
          );
        })}
        {media.length === 0 && (
          <EmptyState>
            {phone
              ? "Nothing here yet — tap Add media to add a mockup template."
              : "Nothing here yet — add a mockup template from the left."}
          </EmptyState>
        )}
      </div>
      {phone && selectedIndex !== null && media[selectedIndex] !== undefined && (
        <ReelMoves
          media={media}
          index={selectedIndex}
          onReorder={onReorder}
          onRemove={onRemove}
          onView={onView}
          onAdjust={onAdjust}
          onDone={onDeselect}
        />
      )}
    </div>
  );
}

/** `read` of a mockup's entry id; nothing for a plain file. */
function entryOf<T>(entry: MediaEntry, read: (id: string) => T): T | undefined {
  return typeof entry === "string" || entry.id === undefined ? undefined : read(entry.id);
}

function reelHint(images: number, phone: boolean): string {
  if (images >= MAX_IMAGES) {
    return `At Etsy's ${MAX_IMAGES}-image limit — remove one before adding another`;
  }
  return phone
    ? "Tap an image to view, adjust, move or remove it"
    : "Drag a tile to change the order Etsy shows them in";
}

/** Phone browsers carry a dragged tile only sometimes, after a long press, so a
 * selected tile gets a bar that moves it under the same rules a drop obeys. */
function ReelMoves({
  media,
  index,
  onReorder,
  onRemove,
  onView,
  onAdjust,
  onDone,
}: {
  media: readonly MediaEntry[];
  index: number;
  onReorder: (from: number, to: number) => void;
  onRemove: (index: number) => void;
  onView: ((index: number) => void) | undefined;
  onAdjust: (() => void) | undefined;
  onDone: (() => void) | undefined;
}) {
  const entry = media[index] as MediaEntry;
  const label = mediaLabel(entry);
  const video = mediaKind(entry) === "video";
  const move = (to: number) => (canReorder(media, index, to) ? () => onReorder(index, to) : null);
  const earlier = index > 0 ? move(index - 1) : null;
  const later = index < media.length - 1 ? move(index + 1) : null;
  const first = index === 0 ? null : move(0);
  const stuck = earlier === null && later === null && first === null;
  useEscape(onDone);
  return (
    <div
      className="reel-moves sticky bottom-[calc(var(--phone-tabbar-h)+var(--space-2))] z-6 [box-shadow:var(--shadow-md)] flex flex-col gap-2 mt-3 py-2 px-3 rounded-md bg-neutral-100 border border-divider [&_.btn]:border [&_.btn]:border-divider [&_.btn]:[background:var(--color-surface)] [&_.btn]:font-body [&_.btn]:font-semibold [&_.btn]:text-text [&_.btn]:inline-flex [&_.btn]:items-center [&_.btn]:gap-[4px] [&_.btn]:justify-center [&_.btn]:min-w-[44px] [&_.btn]:min-h-[44px] [&_.btn]:px-[10px] [&_.btn]:text-md [&_.btn_svg]:size-[20px] phone-landscape:flex-row phone-landscape:flex-wrap phone-landscape:items-center"
      role="group"
      aria-label={`Move ${label}`}
    >
      <div className="flex items-center gap-1 phone-landscape:flex-[1_1_0] phone-landscape:min-w-0">
        <span className="flex-[1_1_auto] min-w-0 text-md whitespace-nowrap overflow-hidden text-ellipsis">
          {`${video ? "Video" : "Image"} ${index + 1}: `}
          <strong>{label}</strong>
        </span>
        {onView !== undefined && (
          <button type="button" className="btn btn-ghost" onClick={() => onView(index)}>
            View
          </button>
        )}
        {onAdjust !== undefined && (
          <button type="button" className="btn btn-ghost" onClick={onAdjust}>
            Adjust
          </button>
        )}
        {onDone !== undefined && (
          <button type="button" className="btn btn-ghost" aria-label="Done" onClick={onDone}>
            <XIcon aria-hidden="true" />
          </button>
        )}
      </div>
      {video && stuck && (
        <span className="text-md text-ink-muted phone-landscape:order-1 phone-landscape:basis-full">
          Etsy shows a listing&rsquo;s video second, so it stays in that place
        </span>
      )}
      <div className="flex gap-1 phone-landscape:flex-none">
        <button
          type="button"
          className="btn btn-ghost"
          aria-label="Move earlier"
          disabled={earlier === null}
          onClick={earlier ?? undefined}
        >
          <ArrowLeftIcon aria-hidden="true" />
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          aria-label="Move later"
          disabled={later === null}
          onClick={later ?? undefined}
        >
          <ArrowRightIcon aria-hidden="true" />
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={first === null}
          onClick={first ?? undefined}
        >
          Make thumbnail
        </button>
        <button
          type="button"
          className="btn btn-ghost ml-auto phone-landscape:ml-0"
          aria-label={`Remove ${label}`}
          onClick={() => onRemove(index)}
        >
          <TrashIcon aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/** Escape lets go of the selected tile -- unless it is closing the full-size
 * view, Adjust's screen or a sheet over it, which have their own Escape. */
function useEscape(onDone: (() => void) | undefined) {
  useEffect(() => {
    if (onDone === undefined) return;
    const onKey = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        document.querySelector(".lightbox, .phone-screen, .modal-root") !== null
      ) {
        return;
      }
      onDone();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onDone]);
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
  onValues: (() => void) | undefined;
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
  onValues,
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
        className="rtile__face phone:w-full phone:h-auto phone:aspect-[1] phone:[&_img]:[-webkit-touch-callout:none] phone:[&_img]:select-none"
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
          className="absolute bottom-[5px] right-[5px] size-[19px] rounded-sm [background:color-mix(in_srgb,_var(--color-neutral-900)_78%,_transparent)] text-bg text-sm leading-none flex items-center justify-center cursor-pointer phone:hidden"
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
      {onValues !== undefined && (
        <button
          type="button"
          className="btn btn-secondary mt-1 min-h-[44px] w-full px-2 text-md"
          aria-label={`Values for ${label}`}
          onClick={onValues}
        >
          <SlidersHorizontalIcon size={18} aria-hidden="true" />
          Values
        </button>
      )}
    </div>
  );
}

/** Top right of a mockup tile: how many layers it draws (screen 01), and amber when one of
 * them has a problem that blocks deploy. */
function TileBadges({ layerCount, hasIssues }: { layerCount: number; hasIssues: boolean }) {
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
