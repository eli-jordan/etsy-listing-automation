import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { type ReactNode, useCallback, useState } from "react";
import { templatePhotoUrl } from "../../api/calibrator";
import { listingSceneArtworkUrl } from "../../api/listings";
import { client, dataOf } from "../../api/client";
import { maskUrl } from "../../api/preparation";
import { templatesQuery } from "../../api/queries";
import { Lightbox, type LightboxItem } from "../../components/Lightbox";
import { useCheckedPicture } from "../../hooks/useCheckedPicture";
import { LAYERS_FAILED, useLayersShown } from "../../hooks/useLayersShown";
import type { Sample } from "../../api/samples";
import {
  type Artwork,
  type MediaOwner,
  type SceneSource,
  mediaKind,
  mediaLabel,
  pictureFor,
  sceneSource,
} from "../../media";
import type { MediaEntry, MediaFileSummary, ListingDetail, TemplateSummary } from "../../types";
import { type EntryLayers, imagesWithIssues, useEntryLayers } from "./entryLayers";
import { defaultSample } from "./gallerySamples";
import { newestProof } from "./perOrder";
import { MediaLocator } from "./MediaLocator";
import { MediaReel } from "./MediaReel";
import { type PaneOpener, PreviewPane } from "../../mockups/PreviewPane";
import { PhoneScreen } from "../../phone/PhoneScreen";
import { PhoneSheet } from "../../phone/PhoneSheet";
import { useIsPhone, useIsPhoneLandscape } from "../../phone/usePhone";
import { useData } from "../../shell/query";
import { isBoolean, isNullableNumber, useViewState, viewScope } from "./editorView";
import {
  type Focus,
  type FocusRef,
  type FocusView,
  firstFocus,
  focusRef,
  isFocusRef,
  restoreFocus,
  viewFocus,
} from "./focus";
import * as edits from "./mediaEdits";
import { type Positions, positionSignature } from "./positions/document";
import type { LiveSource } from "./positions/useLiveScene";
import {
  type Positioning,
  positionTarget,
  usePositioning,
  useSavedPositions,
} from "./positions/usePositioning";

interface Props {
  detail: ListingDetail;
  onUpdate: (patch: Record<string, unknown>) => void;
  artwork?: Artwork | null;
  owner?: MediaOwner | null;
  onFlush?: () => void;
  /** A custom listing's samples, whose proofs its mockups print; `null` until they load. */
  samples?: Sample[] | null;
  /** Opens the image editor (a phone's Values sheet) on a gallery mockup, by entry id; only a
   * saved listing's. */
  onEdit?: (entry: string) => void;
}

function mediaOwner(owner: MediaOwner | null | undefined, name: string): MediaOwner | null {
  if (owner !== undefined) return owner;
  return name ? { kind: "listing", name } : null;
}

/** A draft and an unsaved listing template (one with `copies`) have no
 * directory, so no files of their own to list. */
function ownDirectory(owner: MediaOwner | null): MediaOwner | null {
  return owner === null || owner.copies !== undefined ? null : owner;
}

const NO_TEMPLATES: TemplateSummary[] = [];

/** What the first of these loads that failed says. */
function failedLoad(loads: [{ error: Error | null }, string][]): string {
  return loads.find(([read]) => read.error)?.[1] ?? "";
}
const NO_FILES: MediaFileSummary[] = [];

export function ImagesTab({ detail, onUpdate, artwork, owner, onFlush, samples, onEdit }: Props) {
  const templatesRead = useData(templatesQuery);
  const sharedRead = useData({
    queryKey: ["common-media"],
    queryFn: () => dataOf(client.GET("/api/common-media")),
  });
  const landscape = useIsPhoneLandscape();
  const templates = templatesRead.data ?? NO_TEMPLATES;
  const shared = sharedRead.data ?? NO_FILES;

  const listing = mediaOwner(owner, detail.name);
  const directory = ownDirectory(listing);
  const directoryKind = directory?.kind ?? null;
  const directoryName = directory?.name ?? null;
  const scope = directory === null ? null : viewScope(directory.kind, directory.name);

  const [pointed, setPointed] = useState<Focus | null>(null);
  const [remembered, setRemembered] = useViewState<FocusRef | null>(
    scope,
    "focus",
    null,
    isFocusRef,
  );
  const [lightboxIndex, setLightboxIndex] = useViewState<number | null>(
    scope,
    "lightbox",
    null,
    isNullableNumber,
  );
  const [actualSize, setActualSize] = useViewState(scope, "actual-size", false, isBoolean);

  const { adjusting, startAdjusting, stopAdjusting } = useAdjustScreen();

  function pointAt(next: Focus) {
    setPointed(next);
    setRemembered(focusRef(next));
    stopAdjusting();
  }

  const letGo = useCallback(() => {
    setPointed(null);
    setRemembered(null);
    stopAdjusting();
  }, [setRemembered, stopAdjusting]);

  const localRead = useData({
    queryKey: ["media-files", directoryKind, directoryName],
    queryFn: () =>
      directoryKind === "listing-template"
        ? dataOf(
            client.GET("/api/listing-templates/{template}/media-files", {
              params: { path: { template: directoryName ?? "" } },
            }),
          )
        : dataOf(
            client.GET("/api/listings/{listing}/media-files", {
              params: { path: { listing: directoryName ?? "" } },
            }),
          ),
    enabled: directoryName !== null,
  });
  const local = localRead.data ?? NO_FILES;
  const status = failedLoad([
    [localRead, "failed to load this listing's files"],
    [sharedRead, "failed to load shared files"],
    [templatesRead, "failed to load templates"],
  ]);

  const saved = useSavedPositions(detail);
  const savedMedia = useSavedMedia(detail);
  const layers = useEntryLayers(editedListing(onEdit, detail.name), detail.media);
  const perOrder = detail.kind === "custom" ? (samples ?? null) : undefined;
  const scene: Artwork | null =
    artwork !== undefined ? artwork : listingScene(detail, saved, savedMedia, perOrder, layers);
  const state: edits.MediaState = { ...detail, newSample: defaultSample(perOrder ?? null) };

  function apply(patch: Record<string, unknown> | null) {
    if (patch !== null) onUpdate(patch);
  }

  const lightboxItems: LightboxItem[] = detail.media.map((entry, index) => ({
    id: `${mediaLabel(entry)}-${index}`,
    label: mediaLabel(entry),
    url: pictureFor(entry, scene, "full", listing),
    kind: mediaKind(entry),
  }));

  const files = directory === null ? shared : [...local, ...shared];
  const phone = useIsPhone();
  const upright = isUpright(phone, landscape);
  const focus =
    pointed ??
    restoreFocus(remembered, templates, files) ??
    initialFocus(upright, detail, templates, files);
  const view = useCheckedView(
    focus === null ? null : viewFocus(focus, detail, templates, scene, listing),
  );
  const selectedIndex = view?.reelIndex ?? null;

  const target = positionTarget(
    focus,
    selectedIndex !== null,
    artwork === undefined && owner === undefined && detail.name !== "",
  );
  const positioning = usePositioning({
    positions: detail.template_positions,
    appliesTo: (template) =>
      `Applies to all ${templateEntries(detail, template)} ${template} colours in this listing`,
    ...target,
    summary: templates.find((t) => t.name === target.template),
    savedComposite: view?.picture ?? "",
    saved,
    onPositions: (positions) => onUpdate({ template_positions: positions }),
    onFlush,
    adjustScreen: upright,
  });

  const adjustable = adjustTarget(upright, selectedIndex, positioning);
  const [adding, setAdding] = useState(false);
  const closeAdding = useCallback(() => setAdding(false), []);
  const locator = (
    <MediaLocator
      detail={detail}
      templates={templates}
      local={directory === null ? null : local}
      owner={listing}
      shared={shared}
      onToggleTemplate={(template, colour) => apply(edits.toggleEntry(state, template, colour))}
      onToggleFile={(ref) => apply(edits.toggleFile(detail, ref))}
      onAddMissingColours={(template) => apply(edits.addEveryMissingColour(state, template))}
      onToggleSwatchSource={(template) => apply(edits.toggleSwatchSource(state, template))}
      onFocus={pointAt}
      scope={scope}
    />
  );

  const pane = (
    <PreviewPane
      view={view}
      positioning={positioning}
      source={liveSource(detail, focus, scene, selectedIndex)}
      opener={reelOpener(view, setLightboxIndex)}
      emptyText={emptyStageText(phone)}
      phone={phone}
      adjustScreen={upright}
      actions={
        view === null ? null : (
          <>
            <EditImage media={detail.media} index={view.reelIndex} onEdit={onEdit} />
            <ToggleButton view={view} onToggle={toggleFocused} />
          </>
        )
      }
    />
  );

  function toggleFocused() {
    if (focus === null) return;
    apply(
      focus.kind === "file"
        ? edits.toggleFile(detail, focus.asset.ref)
        : edits.toggleEntry(state, focus.template, focus.colour),
    );
  }

  return (
    <div className="images-tab phone:grid-cols-[minmax(0,1fr)]">
      {phone ? (
        <PhoneSheet
          open={adding}
          title="Add media"
          onClose={closeAdding}
          className="[&_.locator]:p-0 [&_.locator]:[border:none] [&_.locator]:[background:transparent] [&_.locator\_\_title]:hidden [&_.locator\_\_list]:min-h-0 [&_.locator\_\_list]:overflow-visible [&_.loc-tmpl\_\_head]:min-h-[52px] [&_.loc-tmpl_.btn-like]:min-h-[40px] [&_.locator\_\_modes_.seg-opt]:min-h-[44px]"
        >
          {locator}
        </PhoneSheet>
      ) : (
        locator
      )}

      <div className="images-right phone:[&>.reel]:-order-1 phone-landscape:grid phone-landscape:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] phone-landscape:[align-items:start] phone-landscape:[&>.preview-pane]:row-[1/span_2] phone-landscape:[&>.preview-pane]:col-[1] phone-landscape:[&>.preview-pane]:sticky phone-landscape:[&>.preview-pane]:top-(--editor-under-tabs) phone-landscape:[&>.preview-pane]:max-h-[calc(100dvh-var(--editor-under-tabs)-var(--space-2))] phone-landscape:[&>.preview-pane]:overflow-y-auto phone-landscape:[&>.preview-pane]:overscroll-contain phone-landscape:[&>.reel]:row-[1] phone-landscape:[&>.reel]:col-[2] phone-landscape:[&>.app\_\_status]:row-[2] phone-landscape:[&>.app\_\_status]:col-[2]">
        {upright ? null : pane}

        <MediaReel
          media={detail.media}
          scene={scene}
          swatchTemplate={detail.etsy.variation_images ?? null}
          selectedIndex={selectedIndex}
          listing={listing}
          files={files}
          onRemove={(index) => apply(edits.removeAt(detail, index))}
          onReorder={(from, to) => apply(edits.reorder(detail, from, to))}
          onFocus={pointAt}
          positioned={new Set(Object.keys(detail.template_positions ?? {}))}
          layerCounts={layerCounts(layers)}
          withIssues={imagesWithIssues(detail.issues)}
          {...editing(onEdit)}
          {...phoneReel(phone, {
            onAdd: () => setAdding(true),
            onView: setLightboxIndex,
            onDeselect: letGo,
            onAdjust: adjustHandler(adjustable, startAdjusting),
            valuesOf: valuesButton(detail.kind, onEdit),
          })}
        />

        <p role="status" className="app__status">
          {status}
        </p>
      </div>

      <AdjustScreen open={adjusting} target={adjustable} view={view} onClose={stopAdjusting}>
        {pane}
      </AdjustScreen>

      {lightboxIndex !== null && lightboxItems[lightboxIndex] !== undefined && (
        <Lightbox
          items={lightboxItems}
          index={lightboxIndex}
          actualSize={actualSize}
          onActualSizeChange={setActualSize}
          onIndexChange={setLightboxIndex}
          onClose={() => setLightboxIndex(null)}
        />
      )}
    </div>
  );
}

/** `view` with its picture checked behind it: a scene the server found under
 * remembered digests is asked for again if they turn out stale. */
function useCheckedView(view: FocusView | null): FocusView | null {
  const { src, failed } = useLayersShown(useCheckedPicture(view?.picture ?? ""));
  if (view === null) return null;
  const notes = failed
    ? [...view.notes, { severity: "block" as const, message: LAYERS_FAILED }]
    : view.notes;
  return { ...view, picture: src, notes };
}

/** Adjust, on an upright phone, opens straight into Position mode, since
 * adjusting is what it is for. */
function useAdjustScreen() {
  const [adjusting, setAdjusting] = useState(false);
  const stopAdjusting = useCallback(() => setAdjusting(false), []);
  const startAdjusting = useCallback((positioning: Positioning) => {
    setAdjusting(true);
    if (!positioning.on) positioning.toggle();
  }, []);
  return { adjusting, startAdjusting, stopAdjusting };
}

/** None on an upright phone, where there is no pane and a selection is only a
 * moves bar. */
function initialFocus(
  upright: boolean,
  detail: ListingDetail,
  templates: readonly TemplateSummary[],
  files: readonly MediaFileSummary[],
): Focus | null {
  return upright ? null : firstFocus(detail.media, templates, files);
}

function isUpright(phone: boolean, landscape: boolean): boolean {
  return phone && !landscape;
}

function adjustTarget(
  upright: boolean,
  selectedIndex: number | null,
  positioning: Positioning | null,
): Positioning | null {
  return upright && selectedIndex !== null ? positioning : null;
}

function phoneReel(
  phone: boolean,
  handlers: {
    onAdd: () => void;
    onView: (index: number) => void;
    onDeselect: () => void;
    onAdjust: (() => void) | undefined;
    valuesOf: (entry: MediaEntry) => (() => void) | undefined;
  },
) {
  if (!phone) return {};
  const { onAdjust, ...rest } = handlers;
  return onAdjust === undefined ? rest : { ...rest, onAdjust };
}

/** What a phone's image offers to change: the values in its layers, and on a custom listing its
 * sample, whether it has layers or not. */
function valuesButton(kind: ListingDetail["kind"], onEdit: ((entry: string) => void) | undefined) {
  return (entry: MediaEntry) => {
    if (onEdit === undefined || typeof entry === "string") return undefined;
    const { id, layers } = entry;
    if (id === undefined || (kind !== "custom" && !layers)) return undefined;
    return () => onEdit(id);
  };
}

function adjustHandler(
  target: Positioning | null,
  start: (positioning: Positioning) => void,
): (() => void) | undefined {
  return target === null ? undefined : () => start(target);
}

function AdjustScreen({
  open,
  target,
  view,
  onClose,
  children,
}: {
  open: boolean;
  target: Positioning | null;
  view: FocusView | null;
  onClose: () => void;
  children: ReactNode;
}) {
  if (!open || target === null || view === null) return null;
  return (
    <PhoneScreen
      title={view.title}
      onClose={onClose}
      className="adjust-screen phone:[&_.phone-screen\_\_body]:p-[var(--space-3)_var(--space-3)_calc(var(--space-3)+env(safe-area-inset-bottom,0px))]"
    >
      {children}
    </PhoneScreen>
  );
}

/** The gallery as last saved: the server renders a scene from the saved listing, so a URL
 * that changed before the save landed would cache the picture of the old choice. */
function useSavedMedia(detail: ListingDetail): readonly MediaEntry[] {
  const [saved, setSaved] = useState({ at: detail.modified_at, media: detail.media });
  if (saved.at !== detail.modified_at) {
    setSaved({ at: detail.modified_at, media: detail.media });
  }
  return saved.at === detail.modified_at ? saved.media : detail.media;
}

/** Only an editable listing's layer files are read. */
function editedListing(onEdit: ((entry: string) => void) | undefined, name: string): string {
  return onEdit === undefined ? "" : name;
}

function editing(onEdit: ((entry: string) => void) | undefined) {
  return onEdit === undefined ? {} : { onEdit };
}

function layerCounts(layers: Readonly<Record<string, EntryLayers>>): Record<string, number> {
  return Object.fromEntries(Object.entries(layers).map(([entry, { count }]) => [entry, count]));
}

/** Each entry's URL changes with what it prints and with its layers. A custom listing has no
 * design file: its scenes print each entry's sample, and its newest proof stands for the rest,
 * since a new samples run makes proofs again under the same ids. */
function listingScene(
  detail: ListingDetail,
  saved: Positions | null | undefined,
  savedMedia: readonly MediaEntry[],
  perOrder: readonly Sample[] | null | undefined,
  layers: Readonly<Record<string, EntryLayers>>,
): SceneSource | null {
  const signatures = Object.fromEntries(
    Object.entries(saved ?? {}).map(([template, entry]) => [template, positionSignature(entry)]),
  );
  const entries = Object.fromEntries(
    savedMedia.flatMap((entry) => {
      if (typeof entry === "string" || entry.id === undefined) return [];
      const sample =
        perOrder !== undefined && entry.sample ? `${entry.sample.id}-${entry.sample.proof}` : "";
      const own = [
        sample,
        layers[entry.id]?.version.slice(0, 12),
        entry.layers ? detail.modified_at : null,
      ]
        .filter(Boolean)
        .join(".");
      return own ? [[entry.id, own]] : [];
    }),
  );
  if (perOrder === undefined) {
    const source = sceneSource(detail.name, detail.design_content_hash, signatures);
    return source && { ...source, entries };
  }
  if (detail.name === "") return null;
  const newest = newestProof(perOrder ?? [])?.proof.made_at ?? "";
  return {
    listing: detail.name,
    version: `per-order${newest.replace(/\D/g, "")}`,
    positions: signatures,
    entries,
  };
}

function liveSource(
  detail: ListingDetail,
  focus: Focus | null,
  scene: Artwork | null,
  reelIndex: number | null,
): LiveSource | null {
  if (focus?.kind !== "template") return null;
  const { template, colour } = focus;
  const entry = reelIndex === null ? undefined : detail.media[reelIndex];
  const id = typeof entry === "object" ? entry.id : undefined;
  const sample = isSceneSource(scene) && id !== undefined ? scene.entries?.[id] : undefined;
  const version = sample ?? detail.design_content_hash ?? "";
  return {
    photo: templatePhotoUrl(template, colour),
    artwork: (placement) =>
      listingSceneArtworkUrl(detail.name, template, colour, placement, version, id ?? null),
    mask: (placement) => maskUrl(template, placement),
  };
}

function emptyStageText(phone: boolean): string {
  return phone ? "Tap an image in the gallery to see it here" : "Point at something on the left";
}

function reelOpener(view: FocusView | null, onOpen: (index: number) => void): PaneOpener {
  const reelIndex = view?.reelIndex ?? null;
  return {
    title:
      reelIndex !== null
        ? "Open the listing's images at full size"
        : "Add it to the listing to open it at full size",
    onOpen: () => {
      if (reelIndex !== null) onOpen(reelIndex);
    },
  };
}

function ToggleButton({ view, onToggle }: { view: FocusView; onToggle: () => void }) {
  return (
    <button
      type="button"
      className={view.reelIndex !== null ? "btn btn-secondary btn-sm" : "btn btn-primary btn-sm"}
      onClick={onToggle}
    >
      {view.reelIndex !== null ? "Remove from listing" : "+ Add to listing"}
    </button>
  );
}

function isSceneSource(artwork: Artwork | null): artwork is SceneSource {
  return typeof artwork === "object" && artwork !== null && "listing" in artwork;
}

/** Beside the preview of a gallery mockup: opens it in the image editor, where its sample
 * is chosen too (interactions.md, *Opening the editors*). A plain file has none, nor has a
 * phone, where the tile's Values button stands for it. */
function EditImage({
  media,
  index,
  onEdit,
}: {
  media: readonly MediaEntry[];
  index: number | null;
  onEdit: ((entry: string) => void) | undefined;
}) {
  const phone = useIsPhone();
  const entry = index === null ? undefined : media[index];
  if (phone || onEdit === undefined || typeof entry !== "object" || entry.id === undefined)
    return null;
  const id = entry.id;
  return (
    <button type="button" className="btn btn-secondary btn-sm" onClick={() => onEdit(id)}>
      <PencilSimpleIcon aria-hidden="true" />
      Edit image
    </button>
  );
}

function templateEntries(detail: ListingDetail, template: string): number {
  return detail.media.filter((e) => typeof e !== "string" && e.template === template).length;
}
