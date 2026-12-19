import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { DiamondIcon } from "@phosphor-icons/react/dist/csr/Diamond";
import { DotsSixVerticalIcon } from "@phosphor-icons/react/dist/csr/DotsSixVertical";
import { LockIcon } from "@phosphor-icons/react/dist/csr/Lock";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { MutedClip } from "../../../components/MutedClip";
import { Chip } from "../../../components/ui/Chip";
import { EmptyState } from "../../../components/ui/EmptyState";
import { useLayersShown } from "../../../hooks/useLayersShown";
import {
  type Artwork,
  type MediaOwner,
  mediaKind,
  mediaLabel,
  pictureFor,
  suppliesSwatch,
} from "../../../media";
import { SwipeReveal } from "../../../phone/SwipeReveal";
import { useReorder } from "../../../phone/useReorder";
import type { MediaEntry } from "../../../types";
import { MAX_IMAGES, MAX_VIDEOS, moved } from "../mediaEdits";
import { TileBadges } from "../MediaReel";
import { imageNames } from "./imageNames";
import type { SampleFace } from "./sampleFaces";
import { VideoMark } from "./VideoMark";

/**
 * The listing's gallery on a phone (interactions.md, *Listing images*): a row per image with a
 * handle that drags it (`useReorder`, plan P7), a tap that opens the image's page, and a swipe
 * left that shows its Remove (`SwipeReveal`). The gallery's own rules (`mediaEdits`) say where
 * the others land and which drops are refused.
 */

interface Props {
  media: readonly MediaEntry[];
  scene: Artwork | null;
  listing: MediaOwner | null;
  swatchTemplate: string | null;
  layerCounts: Readonly<Record<string, number>>;
  /** The sample each image prints, on a custom listing. */
  printed: readonly (SampleFace | null)[];
  withIssues: ReadonlySet<number>;
  onReorder: (from: number, to: number) => void;
  onOpen: (index: number) => void;
  onRemove: (index: number) => void;
  onAdd: () => void;
}

export function ImagesList({
  media,
  scene,
  listing,
  swatchTemplate,
  layerCounts,
  printed,
  withIssues,
  onReorder,
  onOpen,
  onRemove,
  onAdd,
}: Props) {
  const reorder = useReorder({
    count: media.length,
    onCommit: onReorder,
    arrange: (from, to) => {
      const next = moved(media, from, to);
      return next === null ? null : next.map((entry) => media.indexOf(entry));
    },
  });
  const images = media.filter((entry) => mediaKind(entry) === "image").length;
  const names = imageNames(media);
  const full = images >= MAX_IMAGES;
  const hint = listHint(images);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-md font-semibold">
            {`${images} of ${MAX_IMAGES} images · ${media.length - images} of ${MAX_VIDEOS} videos`}
          </span>
          {hint !== null && <span className="hint">{hint}</span>}
        </div>
        {/* At Etsy's limit the line beside it says what to do, so Add steps back. */}
        <button
          type="button"
          className={`btn ${full ? "btn-quiet" : "btn-primary"} min-h-[44px]`}
          disabled={full}
          onClick={onAdd}
        >
          <PlusIcon weight="bold" aria-hidden="true" />
          Add image
        </button>
      </div>
      {swatchTemplate !== null && (
        <p className="m-0 flex items-center gap-1 text-sm text-ink-soft">
          <DiamondIcon weight="fill" aria-hidden="true" />
          {`Swatches from ${swatchTemplate}`}
        </p>
      )}
      {media.length === 0 ? (
        <EmptyState>Nothing here yet — tap Add image to add a mockup template.</EmptyState>
      ) : (
        <ol className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Listing images">
          {media.map((entry, index) => (
            <ImageRow
              key={`${mediaLabel(entry)}-${index}`}
              {...reorder.row(index)}
              entry={entry}
              index={index}
              name={names[index] ?? mediaLabel(entry)}
              sample={printed[index] ?? null}
              picture={pictureFor(entry, scene, "tile", listing)}
              swatch={suppliesSwatch(entry, swatchTemplate)}
              layers={typeof entry === "object" && entry.id ? (layerCounts[entry.id] ?? 0) : 0}
              hasIssues={withIssues.has(index + 1)}
              handle={pinned(media, index) ? null : reorder.handle(index)}
              onOpen={() => onOpen(index)}
              onRemove={() => onRemove(index)}
            />
          ))}
        </ol>
      )}
    </div>
  );
}

/** What the list says under its counts: only what to do at Etsy's limit, since a handle drags
 * and a tap opens without being told (seller review). */
function listHint(images: number): string | null {
  return images >= MAX_IMAGES
    ? `At Etsy's ${MAX_IMAGES}-image limit — remove one before adding another`
    : null;
}

/** The featured video keeps the second place Etsy gives it, so it has no handle. */
function pinned(media: readonly MediaEntry[], index: number): boolean {
  const entry = media[index];
  return index === 1 && entry !== undefined && mediaKind(entry) === "video";
}

function ImageRow({
  ref,
  entry,
  index,
  name,
  sample,
  picture,
  swatch,
  layers,
  hasIssues,
  handle,
  onOpen,
  onRemove,
}: {
  ref: (element: HTMLElement | null) => (() => void) | undefined;
  entry: MediaEntry;
  index: number;
  name: string;
  sample: SampleFace | null;
  picture: string;
  swatch: boolean;
  layers: number;
  hasIssues: boolean;
  handle: ReturnType<ReturnType<typeof useReorder>["handle"]> | null;
  onOpen: () => void;
  onRemove: () => void;
}) {
  const video = mediaKind(entry) === "video";
  return (
    <li ref={ref} className="relative rounded-[12px] data-lifted:[box-shadow:var(--shadow-md)]">
      <SwipeReveal
        actions={[
          {
            label: `Remove ${name}`,
            short: "Remove",
            icon: <TrashIcon />,
            tone: "bad",
            onPress: onRemove,
          },
        ]}
        reachable
        className="flex items-center rounded-[12px] border border-divider bg-surface"
      >
        {handle === null ? (
          <span
            className="grid min-h-[44px] w-[44px] flex-none place-items-center text-ink-faint"
            title="The video stays second"
          >
            <LockIcon size={18} aria-hidden="true" />
          </span>
        ) : (
          <span
            {...handle}
            data-swipe-ignore
            className="grid min-h-[64px] w-[44px] flex-none cursor-grab place-items-center text-ink-faint select-none"
            title="Drag to reorder"
            aria-hidden="true"
          >
            <DotsSixVerticalIcon size={22} weight="bold" />
          </span>
        )}
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-3 py-2 pr-2 text-left [border:none] [background:none]"
          aria-label={`Open ${name}`}
          onClick={onOpen}
        >
          <RowPicture entry={entry} index={index} picture={picture} hasIssues={hasIssues} />
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="truncate font-body text-md font-semibold text-text">{name}</span>
            <span className="chips gap-1 [&>.chip]:min-h-[24px] [&>.chip]:px-2 [&>.chip]:py-0 [&>.chip]:text-sm">
              {index === 0 && <Chip on>Etsy thumbnail</Chip>}
              {index === 1 && video && <Chip>Featured · shown 2nd</Chip>}
              {sample !== null && (
                <Chip title={`Prints ${sample.name}'s sample`}>
                  {sample.photo !== null && (
                    <img
                      src={sample.photo}
                      alt=""
                      loading="lazy"
                      className="-ml-[5px] size-[18px] rounded-pill object-cover"
                    />
                  )}
                  {sample.name}
                </Chip>
              )}
              {swatch && (
                <Chip>
                  <DiamondIcon weight="fill" aria-hidden="true" />
                  Swatch
                </Chip>
              )}
              {layers > 0 && <Chip>{`${layers} ${layers === 1 ? "layer" : "layers"}`}</Chip>}
            </span>
          </span>
          <CaretRightIcon className="flex-none text-ink-faint" aria-hidden="true" />
        </button>
      </SwipeReveal>
    </li>
  );
}

function RowPicture({
  entry,
  index,
  picture,
  hasIssues,
}: {
  entry: MediaEntry;
  index: number;
  picture: string;
  hasIssues: boolean;
}) {
  const { src } = useLayersShown(picture);
  const label = mediaLabel(entry);
  const video = mediaKind(entry) === "video";
  return (
    <span className="relative size-[64px] flex-none overflow-hidden rounded-md bg-neutral-100 [&>img]:size-full [&>img]:object-cover [&>video]:size-full [&>video]:object-cover">
      {video ? (
        <MutedClip src={picture} label={label} />
      ) : (
        <img src={src} alt="" loading="lazy" decoding="async" draggable={false} />
      )}
      <span className="absolute top-[3px] left-[3px] grid size-[19px] place-items-center rounded-[50%] bg-bg text-2xs font-semibold">
        {index + 1}
      </span>
      {video && (
        <VideoMark className="absolute bottom-[3px] left-[3px] size-[20px] rounded-pill text-2xs" />
      )}
      <TileBadges layerCount={0} hasIssues={hasIssues} />
    </span>
  );
}
