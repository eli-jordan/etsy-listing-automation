import { useState } from "react";
import { MutedClip } from "../../components/MutedClip";
import { galleryPicture, pictureFor } from "../../media";
import type { RenderSnapshot } from "../../types";
import {
  formatPriceRange,
  type AfterImageTile,
  type AfterVideoTile,
  type BeforeImageTile,
  type BeforeVideoTile,
  type ColoursBlock,
  type Comparison as ComparisonData,
  type DriftedField,
  type PriceBlock,
  type StringListBlock,
  type TextBlock,
} from "./comparison";
import { DriftTextRow, DriftValueRow } from "./DriftRows";
import { BLOCK_LABEL, DIFF } from "./ui";
import { wordDiff } from "./wordDiff";
import { Spinner } from "../../components/ui/Spinner";
import { Chip } from "../../components/ui/Chip";
import { EmptyThumb } from "../../components/ui/EmptyState";

const THUMB_WRAP = "m-0";
/** A square tile its picture or clip fills; a mark (`--new`, `--gone`) outlines it. */
const THUMB =
  "dv-thumb relative flex max-w-full items-center justify-center overflow-hidden rounded-sm bg-neutral-200 [aspect-ratio:1] [&_img]:block [&_img]:h-full [&_img]:w-full [&_img]:object-cover [&_video]:block [&_video]:h-full [&_video]:w-full [&_video]:object-cover";
const NEW = "dv-thumb--new [outline:2px_solid_var(--color-accent-2)] [outline-offset:-2px]";
const GONE =
  "[outline:2px_solid_var(--color-danger)] [outline-offset:-2px] [&_img]:opacity-35 [&_img]:[filter:grayscale(1)]";
/** A re-rendered image: the after block's green edge, as a red line along the bottom. Drawn
 * over the image, which would cover an inset shadow. */
const REPLACED =
  "dv-thumb--replaced after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] after:bg-danger after:content-['']";
const CAPTION = "mt-[3px] text-2xs leading-[1.25] text-ink-soft";
const BADGE =
  "absolute inset-x-[4px] bottom-[4px] rounded-[3px] text-center text-2xs leading-[16px] font-bold";
const BADGES = {
  new: `${BADGE} dv-thumb__badge--new bg-accent-2-700 text-bg`,
  moved: `${BADGE} dv-thumb__badge--moved bg-neutral-100 text-neutral-800`,
  gone: `${BADGE} dv-thumb__badge--gone bg-danger text-bg`,
};
const GALLERY = "grid grid-cols-[repeat(5,minmax(0,1fr))] gap-[6px]";

const thumb = (...marks: (string | false)[]) => [THUMB, ...marks.filter(Boolean)].join(" ");

export interface ListingMediaContext {
  name: string;
}

/** The scene that shows the `media:` entry `ref` names; `null` for a shared-asset or
 * listing file, which has no scene. */
function sceneOf(renderSnapshot: RenderSnapshot | null, ref: string) {
  return renderSnapshot?.scenes.find((s) => s.entries.includes(ref)) ?? null;
}

/** The entry's layers when it has any: its image is them drawn over the scene. */
function layersOf(renderSnapshot: RenderSnapshot | null, ref: string) {
  return renderSnapshot?.layers.find((l) => l.entry === ref) ?? null;
}

interface TileImage {
  src: string | null;
  pending: boolean;
}

/** A file, which has no scene, or a canvas image, which has layers and no scene. */
function unsceneTileImage(
  ref: string,
  listing: ListingMediaContext,
  renderSnapshot: RenderSnapshot | null,
  previewsWaiting: ReadonlySet<string>,
): TileImage {
  const canvas = layersOf(renderSnapshot, ref);
  if (canvas !== null) return canvasTileImage(ref, listing, canvas, previewsWaiting);
  // An entry id has no slash or dot; a file ref always has one.
  const file = ref.includes("/") || ref.includes(".");
  const src = file ? pictureFor(ref, null, "tile", listing.name || null) : null;
  return { src, pending: false };
}

/** A canvas image has layers and no scene: they are drawn over the blank canvas. */
function canvasTileImage(
  ref: string,
  listing: ListingMediaContext,
  layers: RenderSnapshot["layers"][number],
  previewsWaiting: ReadonlySet<string>,
): TileImage {
  if (previewsWaiting.has(`${ref}+layers`)) return { src: null, pending: true };
  if (layers.state !== "cached")
    return { src: layerPreviewUrl(listing.name, ref, layers.layers_hash), pending: false };
  const reviewed = {
    name: listing.name,
    picture_versions: { [ref]: { scene: "", layered: layers.layers_hash } },
  };
  const picture = { id: ref, canvas: "square" as const };
  return { src: galleryPicture(reviewed, picture, { size: "tile" }), pending: false };
}

function afterTileImage(
  ref: string,
  listing: ListingMediaContext,
  renderSnapshot: RenderSnapshot | null,
  previewsWaiting: ReadonlySet<string>,
  imageUrlForRef: ((ref: string) => string | null) | undefined,
): TileImage {
  if (imageUrlForRef !== undefined) return { src: imageUrlForRef(ref), pending: false };
  const scene = sceneOf(renderSnapshot, ref);
  if (scene === null) return unsceneTileImage(ref, listing, renderSnapshot, previewsWaiting);
  const layers = layersOf(renderSnapshot, ref);
  // previews_waiting's keys (run_overview.previews_waiting): the entry, or its layer render.
  if (previewsWaiting.has(layers === null ? ref : `${ref}+layers`)) {
    return { src: null, pending: true };
  }
  if (layers !== null && layers.state !== "cached") {
    return { src: layerPreviewUrl(listing.name, ref, layers.layers_hash), pending: false };
  }
  if (layers === null && scene.state !== "cached") {
    return {
      src: previewUrl(listing.name, scene.template, scene.colour, scene.scene_hash),
      pending: false,
    };
  }
  const versions = { scene: scene.scene_hash, layered: layers?.layers_hash ?? null };
  const picture = { id: ref, template: scene.template, colour: scene.colour };
  const reviewed = { name: listing.name, picture_versions: { [ref]: versions } };
  return { src: galleryPicture(reviewed, picture, { size: "tile" }), pending: false };
}

function AfterTile({
  tile,
  listing,
  renderSnapshot,
  previewsWaiting,
  imageUrlForRef,
}: {
  tile: AfterImageTile;
  listing: ListingMediaContext;
  renderSnapshot: RenderSnapshot | null;
  previewsWaiting: ReadonlySet<string>;
  imageUrlForRef: ((ref: string) => string | null) | undefined;
}) {
  const { src, pending } = afterTileImage(
    tile.ref,
    listing,
    renderSnapshot,
    previewsWaiting,
    imageUrlForRef,
  );

  return (
    <figure className={THUMB_WRAP}>
      <div
        className={thumb(tile.badge === "new" && NEW, tile.reRendered && REPLACED)}
        title={tile.reRendered ? "Changed" : undefined}
      >
        {pending ? <Spinner /> : <img alt={tile.ref} src={src ?? undefined} />}
        {tile.badge === "new" && <span className={BADGES.new}>New</span>}
        {tile.badge === "moved" && <span className={BADGES.moved}>was {tile.movedFrom}</span>}
      </div>
    </figure>
  );
}

function layerPreviewUrl(listing: string, entry: string, layersHash: string): string {
  return `/api/listings/${encodeURIComponent(listing)}/layer-previews/${encodeURIComponent(entry)}?hash=${encodeURIComponent(layersHash)}&scale=tile`;
}

/** Without `hash` the server re-plans the listing to find the preview. */
function previewUrl(
  listing: string,
  template: string,
  colour: string | null,
  sceneHash: string,
): string {
  const base = `/api/listings/${encodeURIComponent(listing)}/previews/${encodeURIComponent(template)}`;
  const path = colour !== null ? `${base}/${encodeURIComponent(colour)}` : base;
  return `${path}?hash=${encodeURIComponent(sceneHash)}&scale=tile`;
}

function BeforeTile({ tile }: { tile: BeforeImageTile }) {
  return (
    <figure className={THUMB_WRAP}>
      <div
        className={thumb(tile.badge === "removed" && GONE, tile.reRendered && REPLACED)}
        title={tile.reRendered ? "Changed" : undefined}
      >
        {tile.url !== null ? (
          <img alt={tile.ref ?? "listing image"} src={tile.url} />
        ) : (
          <EmptyThumb className="size-full" />
        )}
        {tile.badge === "removed" && <span className={BADGES.gone}>Removed</span>}
      </div>
    </figure>
  );
}

function AfterVideo({ tile, listing }: { tile: AfterVideoTile; listing: string }) {
  const isNew = tile.badge === "new";
  return (
    <figure className={THUMB_WRAP}>
      <div className={thumb(isNew && NEW)}>
        <MutedClip src={pictureFor(tile.ref, null, "full", listing || null)} label={tile.ref} />
        {isNew && <span className={BADGES.new}>New</span>}
      </div>
      <figcaption className={CAPTION}>
        {tile.slot === "featured" ? "Featured · 2nd" : `After ${tile.afterImages ?? 0} images`}
      </figcaption>
    </figure>
  );
}

function BeforeVideo({ tile }: { tile: BeforeVideoTile }) {
  const gone = tile.badge === "removed";
  return (
    <figure className={THUMB_WRAP}>
      <div className={thumb(gone && GONE)}>
        {tile.url !== null ? (
          <img alt={tile.ref ?? "listing video"} src={tile.url} />
        ) : (
          <EmptyThumb className="size-full" />
        )}
        {gone && <span className={BADGES.gone}>Removed</span>}
      </div>
      <figcaption className={CAPTION}>
        {tile.ref === null ? "Not uploaded by this tool" : tile.ref.split("/").pop()}
        {tile.inactive && " · Not playing on Etsy"}
      </figcaption>
    </figure>
  );
}

/** A field this plan changes: red under what goes, green with an edge on what comes. */
const BLOCK_TINT = {
  before: "bg-[color-mix(in_srgb,var(--color-danger)_5%,transparent)]",
  after:
    "bg-[color-mix(in_srgb,var(--color-accent-2)_13%,transparent)] [box-shadow:inset_3px_0_0_var(--color-accent-2)]",
};

function Block({
  label,
  changed,
  side,
  children,
}: {
  label: string;
  changed: boolean;
  side: "before" | "after";
  children: React.ReactNode;
}) {
  const tint = changed ? ` ${BLOCK_TINT[side]}` : "";
  return (
    <div className={`dv-block mx-[-10px] grid gap-[6px] rounded-sm px-[10px] py-[8px]${tint}`}>
      <div className={BLOCK_LABEL}>
        <span className="eyebrow">{label}</span>
        {changed && (
          <span
            className={`text-2xs font-bold tracking-[0.06em] uppercase ${side === "before" ? "text-danger-700" : "text-accent-2-700"}`}
          >
            {side === "after" ? "Changes" : "Replaced"}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

function StringList({
  label,
  block,
  side,
}: {
  label: string;
  block: StringListBlock;
  side: "before" | "after";
}) {
  const isAfter = side === "after";
  return (
    <Block label={label} changed={block.changed} side={side}>
      <div className="flex flex-wrap gap-[5px]">
        {(isAfter ? block.after : block.before).map((value) => {
          const added = isAfter && block.added.includes(value);
          const removed = !isAfter && block.removed.includes(value);
          return (
            <Chip key={value} className={diffMark(added, removed)}>
              {value}
            </Chip>
          );
        })}
      </div>
    </Block>
  );
}

function TextDiff({
  field,
  isAfter,
}: {
  field: { before: string | null; after: string; changed: boolean };
  isAfter: boolean;
}) {
  if (!isAfter) return field.before ?? "—";
  if (!field.changed) return field.after;
  return wordDiff(field.before ?? "", field.after).map((token, index) => (
    <span key={index} className={token.type === "same" ? undefined : DIFF[token.type]}>
      {token.text}{" "}
    </span>
  ));
}

type Side = "before" | "after";

interface FieldRow {
  key: string;
  cell: (side: Side) => React.ReactNode;
  drift?: DriftedField | null;
}

interface MediaContext {
  listing: ListingMediaContext;
  renderSnapshot: RenderSnapshot | null;
  previewsWaiting: ReadonlySet<string>;
  imageUrlForRef: ((ref: string) => string | null) | undefined;
}

function mediaRows({ images, videos }: ComparisonData, media: MediaContext): FieldRow[] {
  const rows: FieldRow[] = [];
  if (images) {
    rows.push({
      key: "images",
      cell: (side) => (
        <Block label="Images" changed={images.changed} side={side}>
          <div
            className={`${GALLERY} [&>:first-child]:[grid-column:span_2] [&>:first-child]:[grid-row:span_2]`}
          >
            {side === "after"
              ? images.after.map((tile) => <AfterTile key={tile.rank} tile={tile} {...media} />)
              : images.before.map((tile) => <BeforeTile key={tile.rank} tile={tile} />)}
          </div>
        </Block>
      ),
    });
  }
  if (videos) {
    rows.push({
      key: "videos",
      cell: (side) => (
        <Block label="Videos" changed={videos.changed} side={side}>
          <div className={GALLERY}>
            {side === "after"
              ? videos.after.map((tile) => (
                  <AfterVideo key={tile.ref} tile={tile} listing={media.listing.name} />
                ))
              : videos.before.map((tile) => <BeforeVideo key={tile.videoId} tile={tile} />)}
          </div>
        </Block>
      ),
    });
  }
  return rows;
}

function copyRow(
  key: "title" | "description",
  label: string,
  block: TextBlock,
  drifted: DriftedField[],
): FieldRow {
  return {
    key,
    drift: drifted.find((field) => field.key === `etsy:${key}`) ?? null,
    cell: (side) => (
      <Block label={label} changed={block.changed} side={side}>
        <div className={`dv-${key}`}>
          <TextDiff field={block} isAfter={side === "after"} />
        </div>
      </Block>
    ),
  };
}

function coloursRow(colours: ColoursBlock): FieldRow {
  return {
    key: "colours",
    cell: (side) => (
      <Block label="Colours" changed={colours.changed} side={side}>
        <div className="flex flex-wrap gap-y-[8px] gap-x-[12px]">
          {(side === "after" ? colours.after : colours.before).map((colour) => {
            const isNew = side === "after" && colours.added.includes(colour);
            return (
              <span
                key={colour}
                className={`flex items-center gap-[6px] text-sm${isNew ? " font-bold text-accent-2-800" : ""}`}
              >
                {colour}
                {isNew && " · new"}
              </span>
            );
          })}
        </div>
      </Block>
    ),
  };
}

function priceRow(price: PriceBlock): FieldRow {
  return {
    key: "price",
    cell: (side) => (
      <Block label="Price" changed={price.changed} side={side}>
        <div className="text-lg font-bold tabular-nums">
          {formatPriceRange(side === "after" ? price.after : price.before)}
        </div>
      </Block>
    ),
  };
}

function listRow(label: string, block: StringListBlock): FieldRow {
  return {
    key: label,
    cell: (side) => <StringList label={label} block={block} side={side} />,
  };
}

function fieldRows(comparison: ComparisonData, media: MediaContext): FieldRow[] {
  const { title, description, price, colours, tags, materials, drifted } = comparison;
  const present = (row: FieldRow | null): row is FieldRow => row !== null;
  return [
    ...mediaRows(comparison, media),
    ...[
      title && copyRow("title", "Title", title, drifted),
      description && copyRow("description", "Description", description, drifted),
      price && priceRow(price),
      colours && coloursRow(colours),
      tags && listRow("Tags", tags),
      materials && listRow("Materials", materials),
    ].filter(present),
  ];
}

const hasOwnRow = (field: DriftedField) =>
  field.key === "etsy:title" || field.key === "etsy:description";

function PlainRow({ row, sides }: { row: FieldRow; sides: Side[] }) {
  return (
    <div className="dv-row">
      {sides.map((side) => (
        <div key={side} className="dv-cell" data-side={side}>
          {row.cell(side)}
        </div>
      ))}
    </div>
  );
}

function ColumnHeads({ sides, idLabel }: { sides: Side[]; idLabel: string }) {
  return (
    <div className="dv-row dv-row--head">
      {sides.map((side) => (
        <div key={side} className="dv-cell">
          <div className="dv-col__head flex flex-wrap items-baseline justify-between gap-[8px] [&_h3]:m-0 [&_h3]:text-base phone:grid phone:gap-[2px] phone:[&_.eyebrow]:[overflow-wrap:anywhere]">
            <h3>{side === "after" ? "After apply" : "On Etsy now"}</h3>
            <span className="eyebrow">{side === "after" ? "from this plan" : idLabel}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

export function ComparisonView({
  comparison,
  listing,
  renderSnapshot,
  previewsWaiting,
  collapsed,
  etsyListingId,
  imageUrlForRef,
  openDrift,
  onOpenDriftChange,
}: {
  comparison: ComparisonData;
  listing: ListingMediaContext;
  renderSnapshot: RenderSnapshot | null;
  previewsWaiting: ReadonlySet<string>;
  collapsed: boolean;
  etsyListingId: number | null;
  /** Optional fixture resolver for canvases and component galleries. The app
   * normally derives these URLs from the listing's media refs. */
  imageUrlForRef?: (ref: string) => string | null;
  openDrift?: string | null;
  onOpenDriftChange?: (key: string | null) => void;
}) {
  const [ownOpenDrift, setOwnOpenDrift] = useState<string | null>(null);
  const open = onOpenDriftChange ? (openDrift ?? null) : ownOpenDrift;
  const setOpen = onOpenDriftChange ?? setOwnOpenDrift;

  const single = !comparison.hasEtsyListing || collapsed;
  const singleSide: Side = comparison.hasEtsyListing ? "before" : "after";
  const sides: Side[] = single ? [singleSide] : ["before", "after"];
  const rows = fieldRows(comparison, {
    listing,
    renderSnapshot,
    previewsWaiting,
    imageUrlForRef,
  });
  const extraDrift = single ? [] : comparison.drifted.filter((field) => !hasOwnRow(field));

  const driftRow = (field: DriftedField) =>
    field.expandable ? (
      <DriftTextRow
        key={field.key}
        field={field}
        open={open === field.key}
        onToggle={() => setOpen(open === field.key ? null : field.key)}
      />
    ) : (
      <DriftValueRow key={field.key} field={field} />
    );

  return (
    <div className={single ? "dv-compare dv-compare--single" : "dv-compare"}>
      <ColumnHeads
        sides={sides}
        idLabel={etsyListingId !== null ? `listing ${etsyListingId}` : ""}
      />
      {rows.map((row) =>
        row.drift && !single ? (
          driftRow(row.drift)
        ) : (
          <PlainRow key={row.key} row={row} sides={sides} />
        ),
      )}
      {extraDrift.map(driftRow)}
      {!comparison.hasEtsyListing && (
        <p className="m-0 text-sm italic text-ink-soft">Not on Etsy yet.</p>
      )}
    </div>
  );
}

function diffMark(added: boolean, removed: boolean): string {
  if (added) return "dv-chip--add";
  return removed ? "dv-chip--rm" : "";
}
