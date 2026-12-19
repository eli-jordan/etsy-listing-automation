import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { type ReactNode, useCallback, useState } from "react";
import { templatePhotoUrl } from "../../api/calibrator";
import { listingSceneArtworkUrl } from "../../api/listings";
import { client, dataOf } from "../../api/client";
import { maskUrl } from "../../api/preparation";
import { templatesQuery } from "../../api/queries";
import { Lightbox } from "../../components/Lightbox";
import { useCheckedPicture } from "../../hooks/useCheckedPicture";
import { LAYERS_FAILED, useLayersShown } from "../../hooks/useLayersShown";
import type { Sample } from "../../api/samples";
import { type Artwork, type MediaOwner, mediaKind, pictureFor, templateEntries } from "../../media";
import type { MediaEntry, MediaFileSummary, ListingDetail, TemplateSummary } from "../../types";
import { imagesWithIssues, useLayerCounts } from "./entryLayers";
import { defaultSample } from "./gallerySamples";
import { useGallery } from "./gallery";
import { MediaLocator } from "./MediaLocator";
import { MediaReel } from "./MediaReel";
import { type PaneOpener, PreviewPane } from "../../mockups/PreviewPane";
import { PhoneScreen } from "../../phone/PhoneScreen";
import { useIsPhone } from "../../phone/usePhone";
import { useData } from "../../shell/query";
import { isBoolean, isNullableNumber, useViewState, viewScope } from "./editorView";
import {
  type Focus,
  type FocusRef,
  type FocusView,
  entryFocus,
  firstFocus,
  focusRef,
  isFocusRef,
  restoreFocus,
  stillThere,
  viewFocus,
} from "./focus";
import type { TemplateActions } from "./LocatorTemplate";
import * as edits from "./mediaEdits";
import { imageIndex, useImagePage } from "./phone/imageAddress";
import { PhoneImages } from "./phone/PhoneImages";
import type { LiveSource } from "./positions/useLiveScene";
import { type Positioning, positionTarget, usePositioning } from "./positions/usePositioning";
import type { ImagePageEdits, ImagePageRoute } from "./useImageEditorRoute";

interface Props {
  detail: ListingDetail;
  onUpdate: (patch: Record<string, unknown>) => void;
  artwork?: Artwork | null;
  owner?: MediaOwner | null;
  onFlush?: () => void;
  /** A custom listing's samples, whose proofs its mockups print; `null` until they load. */
  samples?: Sample[] | null;
  /** Opens the image editor (a phone's image page) on a gallery mockup, by entry id; only a
   * saved listing's. */
  onEdit?: (entry: string) => void;
  /** A phone's image page by address; without it the page is this tab's own state. */
  imagePage?: ImagePageRoute;
  /** What a phone's image page edits in a saved listing: its layers and its sample. */
  pageEdits?: ImagePageEdits;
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

export function ImagesTab({
  detail,
  onUpdate,
  artwork,
  owner,
  onFlush,
  samples,
  onEdit,
  imagePage,
  pageEdits,
}: Props) {
  const templatesRead = useData(templatesQuery);
  const sharedRead = useData({
    queryKey: ["common-media"],
    queryFn: () => dataOf(client.GET("/api/common-media")),
  });
  const phone = useIsPhone();
  const templates = templatesRead.data ?? NO_TEMPLATES;
  const shared = sharedRead.data ?? NO_FILES;

  const { listing, saved, scene, items: lightboxItems } = useGallery(detail, artwork, owner);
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

  const layers = useLayerCounts(editedListing(onEdit, detail.name), detail.media);
  const perOrder = detail.kind === "custom" ? (samples ?? null) : undefined;
  const state: edits.MediaState = { ...detail, newSample: defaultSample(perOrder ?? null) };

  function apply(patch: Record<string, unknown> | null) {
    if (patch !== null) onUpdate(patch);
  }

  const files = directory === null ? shared : [...local, ...shared];
  const page = useImagePage(imagePage);
  const pageIndex = phone ? imageIndex(detail.media, page.key) : null;
  // A phone points at the image whose page is open, and at nothing else (plan P6).
  const focus =
    pageFocus(detail.media, pageIndex, templates, files) ??
    pointedFocus(phone, pointed, remembered, detail.media, templates, files);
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
      `Applies to all ${templateEntries(detail.media, template)} ${template} colours in this listing`,
    ...target,
    summary: templates.find((t) => t.name === target.template),
    savedComposite: view?.picture ?? "",
    saved,
    onPositions: (positions) => onUpdate({ template_positions: positions }),
    onFlush,
    adjustScreen: phone,
  });

  const adjustable = adjustTarget(phone, selectedIndex, positioning);
  const templateActions: TemplateActions = {
    onToggleTemplate: (template, colour) => apply(edits.toggleEntry(state, template, colour)),
    onAddMissingColours: (template) => apply(edits.addEveryMissingColour(state, template)),
    onToggleSwatchSource: (template) => apply(edits.toggleSwatchSource(state, template)),
    onFocus: pointAt,
  };
  const locatorFor = (onPickTemplate?: (template: string) => void) => (
    <MediaLocator
      detail={detail}
      templates={templates}
      local={directory === null ? null : local}
      owner={listing}
      shared={shared}
      {...templateActions}
      onToggleFile={(ref) => apply(edits.toggleFile(detail, ref))}
      {...canvasAdder(detail, onEdit, () => apply(edits.addCanvas(state)))}
      onFocus={pointAt}
      scope={scope}
      {...(onPickTemplate === undefined ? {} : { onPickTemplate })}
    />
  );

  const pane = (
    <PreviewPane
      view={view}
      placeholder={panePlaceholderFor(detail.media, selectedIndex, scene, listing)}
      positioning={positioning}
      source={liveSource(detail, focus, selectedIndex)}
      opener={reelOpener(view, setLightboxIndex)}
      emptyText={emptyStageText(phone)}
      phone={phone}
      adjustScreen={phone}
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
    if (focus.kind === "canvas") {
      if (selectedIndex !== null) apply(edits.removeAt(detail, selectedIndex));
      return;
    }
    apply(
      focus.kind === "file"
        ? edits.toggleFile(detail, focus.asset.ref)
        : edits.toggleEntry(state, focus.template, focus.colour),
    );
  }

  const adjust = (
    <AdjustScreen open={adjusting} target={adjustable} view={view} onClose={stopAdjusting}>
      {pane}
    </AdjustScreen>
  );

  if (phone) {
    return (
      <PhoneImages
        detail={detail}
        scene={scene}
        listing={listing}
        layerCounts={layers}
        items={lightboxItems}
        status={status}
        locator={locatorFor}
        page={page}
        routed={imagePage !== undefined}
        pageIndex={pageIndex}
        apply={apply}
        templates={templates}
        templateActions={templateActions}
        onChooseSwatch={(template) => apply(edits.chooseSwatchTemplate(state, template))}
        onTurnOffSwatches={() => apply(edits.turnOffSwatches(state))}
        onAddEntry={(template, colour) => apply(edits.addEntry(state, template, colour))}
        samples={perOrder}
        onUpdate={onUpdate}
        onFlush={onFlush}
        pageEdits={pageEdits}
        onPosition={adjustHandler(adjustable, startAdjusting)}
        adjust={adjust}
      />
    );
  }

  return (
    <div className="images-tab">
      {locatorFor()}

      <div className="images-right">
        {pane}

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
          layerCounts={layers}
          withIssues={imagesWithIssues(detail.issues)}
          {...editing(onEdit)}
        />

        <p role="status" className="app__status">
          {status}
        </p>
      </div>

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

/** The tile preview already in the reel's cache, shown behind the stage while the full image loads. */
function panePlaceholderFor(
  media: readonly MediaEntry[],
  selectedIndex: number | null,
  scene: Artwork | null,
  listing: MediaOwner | null,
): string | null {
  const entry = selectedIndex === null ? undefined : media[selectedIndex];
  return entry !== undefined && mediaKind(entry) === "image"
    ? pictureFor(entry, scene, "tile", listing)
    : null;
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

/** Adjust, on a phone, opens straight into Position mode, since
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

/** What the desktop's preview points at: the last thing pointed at, or the first image. A phone
 * has no preview beside its list. */
function pointedFocus(
  phone: boolean,
  pointed: Focus | null,
  remembered: FocusRef | null,
  media: readonly MediaEntry[],
  templates: readonly TemplateSummary[],
  files: readonly MediaFileSummary[],
): Focus | null {
  if (phone) return null;
  return (
    stillThere(pointed ?? restoreFocus(remembered, templates, files), media) ??
    firstFocus(media, templates, files)
  );
}

function adjustHandler(
  target: Positioning | null,
  start: (positioning: Positioning) => void,
): (() => void) | undefined {
  return target === null ? undefined : () => start(target);
}

/** What a phone's open image page points the preview at, for its Adjust position. */
function pageFocus(
  media: readonly MediaEntry[],
  index: number | null,
  templates: readonly TemplateSummary[],
  files: readonly MediaFileSummary[],
): Focus | null {
  const entry = index === null ? undefined : media[index];
  return entry === undefined ? null : restoreFocus(entryFocus(entry), templates, files);
}

/** Position mode opens on its own screen on a phone, from the image page's Adjust position. */
function adjustTarget(
  phone: boolean,
  selectedIndex: number | null,
  positioning: Positioning | null,
): Positioning | null {
  return phone && selectedIndex !== null ? positioning : null;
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

/** A saved listing's gallery can take a canvas, which only the image editor can draw. */
function canvasAdder(
  detail: ListingDetail,
  onEdit: ((entry: string) => void) | undefined,
  add: () => void,
) {
  return onEdit === undefined || detail.name === "" ? {} : { onAddCanvas: add };
}

/** Only an editable listing's layer files are read. */
function editedListing(onEdit: ((entry: string) => void) | undefined, name: string): string {
  return onEdit === undefined ? "" : name;
}

function editing(onEdit: ((entry: string) => void) | undefined) {
  return onEdit === undefined ? {} : { onEdit };
}

function liveSource(
  detail: ListingDetail,
  focus: Focus | null,
  reelIndex: number | null,
): LiveSource | null {
  if (focus?.kind !== "template") return null;
  const { template, colour } = focus;
  const entry = reelIndex === null ? undefined : detail.media[reelIndex];
  const id = typeof entry === "object" ? entry.id : undefined;
  const saved = id === undefined ? undefined : detail.picture_versions[id];
  const version = saved?.scene ?? detail.design_content_hash ?? "";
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

/** Beside the preview of a gallery mockup: opens it in the image editor, where its sample
 * is chosen too (interactions.md, *Opening the editors*). A plain file has none, nor has a
 * phone, whose image page holds its layers and sample. */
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
