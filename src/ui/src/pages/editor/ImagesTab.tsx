import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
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
import { type Gallery, useGallery } from "./gallery";
import { MediaLocator } from "./MediaLocator";
import { MediaReel } from "./MediaReel";
import { type PaneOpener, PreviewPane } from "../../mockups/PreviewPane";
import { useIsPhone } from "../../phone/usePhone";
import { useData } from "../../shell/query";
import {
  arriveAt,
  isBoolean,
  isNullableNumber,
  isNullableString,
  useViewState,
  type ViewScope,
  viewScope,
} from "./editorView";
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
import { type GalleryEdits, galleryEdits } from "./mediaEdits";
import { type Adjusting, PhoneImages } from "./phone/PhoneImages";
import { useImagePage } from "./phone/phoneAddress";
import type { LiveSource } from "./positions/useLiveScene";
import {
  paneOf,
  type Positioning,
  positionTarget,
  usePositioning,
} from "./positions/usePositioning";
import type { ImagePageEdits } from "./useImageEditorRoute";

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
  /** What a phone's image page edits in a saved listing: its layers and its sample. */
  pageEdits?: ImagePageEdits;
  /** The listing's gallery as the editor's shell built it; the tab builds its own without. */
  gallery?: Gallery;
  /** The image the address opened the tab on. */
  opensOn?: Opening | null;
  /** The address of the review that opened the editor on an image: a way back beside it. */
  reviewUrl?: string | null;
}

/** An image to point at, by entry id, and the visit that asked for it: a reload is the same
 * visit, and leaves what was pointed at since alone. */
interface Opening {
  image: string;
  visit: string;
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

export function ImagesTab(props: Props) {
  const { gallery } = props;
  return gallery === undefined ? (
    <OwnGallery {...props} />
  ) : (
    <Images {...props} gallery={gallery} />
  );
}

/** The tab mounted alone, without the shell's gallery. */
function OwnGallery(props: Props) {
  return <Images {...props} gallery={useGallery(props.detail, props.artwork, props.owner)} />;
}

function Images({
  detail,
  onUpdate,
  artwork,
  owner,
  onFlush,
  samples,
  onEdit,
  pageEdits,
  gallery,
  opensOn = null,
  reviewUrl = null,
}: Props & { gallery: Gallery }) {
  const templatesRead = useData(templatesQuery);
  const sharedRead = useData({
    queryKey: ["common-media"],
    queryFn: () => dataOf(client.GET("/api/common-media")),
  });
  const phone = useIsPhone();
  const templates = templatesRead.data ?? NO_TEMPLATES;
  const shared = sharedRead.data ?? NO_FILES;

  const { listing, saved, scene, items: lightboxItems } = gallery;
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

  const isArriving = useOpening(scope, opensOn, (image) => {
    const entry = detail.media.find((each) => typeof each === "object" && each.id === image);
    if (entry !== undefined) setRemembered(entryFocus(entry));
    return entry !== undefined;
  });
  // The stage keeps its size from the first, so its place is known before its picture is.
  const right = useRef<HTMLDivElement>(null);
  const hasArrived = useRef(false);
  useLayoutEffect(() => {
    if (!isArriving || hasArrived.current || right.current === null) return;
    // A rename changes the scope.
    hasArrived.current = true;
    arriveAt(scope, right.current);
  }, [isArriving, scope]);

  function pointAt(next: Focus) {
    setPointed(next);
    setRemembered(focusRef(next));
  }
  // Whoever was sent to an image crosses the templates on the way to its tools, so they take the
  // stage only once the pointer has been over there, or something was pressed.
  const [isKept, setIsKept] = useState(isArriving);
  const release = () => setIsKept(false);
  // An image is opened from the review to move its print.
  const [startsOn] = useState(() => (isArriving ? openedPane(detail.media, opensOn) : null));
  function hoverOver(next: Focus) {
    if (!isKept) pointAt(next);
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
  const edits = galleryEdits(detail, perOrder, onUpdate, onFlush);

  const files = directory === null ? shared : [...local, ...shared];
  const page = useImagePage(detail.media);
  // A phone points at the image whose page is open, and at nothing else (plan P6).
  const focus =
    pageFocus(detail.media, page.index, templates, files) ??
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
    // A phone's template card says it already, under its colours.
    appliesTo: (template) =>
      phone
        ? null
        : `Applies to all ${templateEntries(detail.media, template)} ${template} colours in this listing`,
    ...target,
    summary: templates.find((t) => t.name === target.template),
    savedComposite: view?.picture ?? "",
    saved,
    onPositions: (positions) => onUpdate({ template_positions: positions }),
    onFlush,
    phone,
    startsOn,
  });
  const source = liveSource(detail, focus, selectedIndex);
  const adjusting = useAdjusting(
    page.key,
    phone && selectedIndex !== null ? positioning : null,
    source,
    startsOn !== null,
  );
  const templateActions = actionsOf(edits, hoverOver);
  const locatorFor = (onPickTemplate?: (template: string) => void) => (
    <MediaLocator
      detail={detail}
      templates={templates}
      local={directory === null ? null : local}
      owner={listing}
      shared={shared}
      {...templateActions}
      onToggleFile={edits.toggleFile}
      {...canvasAdder(detail, onEdit, edits.addCanvas)}
      onFocus={hoverOver}
      scope={scope}
      {...(onPickTemplate === undefined ? {} : { onPickTemplate })}
    />
  );

  function toggleFocused() {
    if (focus === null) return;
    if (focus.kind === "canvas") {
      if (selectedIndex !== null) edits.removeAt(selectedIndex);
    } else if (focus.kind === "file") edits.toggleFile(focus.asset.ref);
    else edits.toggleTemplate(focus.template, focus.colour);
  }

  if (phone) {
    return (
      <PhoneImages
        detail={detail}
        gallery={gallery}
        layerCounts={layers}
        status={status}
        locator={locatorFor}
        page={page}
        edits={edits}
        templates={templates}
        templateActions={templateActions}
        samples={perOrder}
        pageEdits={pageEdits}
        adjusting={adjusting}
      />
    );
  }

  const editImage = <EditImage media={detail.media} index={selectedIndex} onEdit={onEdit} />;
  return (
    <div className="images-tab" onClickCapture={release}>
      {locatorFor()}

      <div className="images-right" ref={right} onPointerOver={release}>
        <PreviewPane
          view={view}
          placeholder={panePlaceholderFor(detail.media, selectedIndex, scene, listing)}
          positioning={positioning}
          source={source}
          opener={reelOpener(view, setLightboxIndex)}
          emptyText="Point at something on the left"
          phone={false}
          actions={
            view === null ? null : (
              <>
                {reviewUrl === null && editImage}
                <ToggleButton view={view} onToggle={toggleFocused} />
              </>
            )
          }
          lasting={
            reviewUrl !== null && (
              <>
                {editImage}
                <Link className="btn btn-primary btn-sm" to={reviewUrl}>
                  Back to review
                </Link>
              </>
            )
          }
        />

        <MediaReel
          media={detail.media}
          scene={scene}
          swatchTemplate={detail.etsy.variation_images ?? null}
          selectedIndex={selectedIndex}
          listing={listing}
          files={files}
          onRemove={edits.removeAt}
          onReorder={edits.reorder}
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

/** Calls `show` as the tab first renders, unless this visit has had it. Whether it was called,
 * and there was something to show. */
function useOpening(scope: ViewScope, opensOn: Opening | null, show: (image: string) => boolean) {
  const [visit, setVisit] = useViewState(scope, "opened", null, isNullableString);
  const [shown, setShown] = useState<boolean | null>(null);
  if (shown !== null) return shown;
  const isNew = opensOn !== null && opensOn.visit !== visit;
  if (isNew) setVisit(opensOn.visit);
  const next = isNew && show(opensOn.image);
  setShown(next);
  return next;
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

/**
 * A phone's Adjust position, in place on the open image page: Position mode on from Adjust
 * position until Done, for that page alone, so another page opens with its picture's swipe and
 * tap. `startsOn`: from the first, for the page the tab opens on.
 */
function useAdjusting(
  pageKey: string | undefined,
  positioning: Positioning | null,
  source: LiveSource | null,
  startsOn: boolean,
): Adjusting | null {
  const [adjusted, setAdjusted] = useState(startsOn ? pageKey : undefined);
  if (positioning === null || source === null || pageKey === undefined) return null;
  return {
    positioning,
    source,
    on: adjusted === pageKey,
    start: () => {
      setAdjusted(pageKey);
      if (!positioning.on) positioning.toggle();
    },
    done: () => {
      setAdjusted(undefined);
      if (positioning.on) positioning.toggle();
    },
  };
}

/** Where Adjust position is on for the image the tab was opened on, a mockup's. */
function openedPane(media: readonly MediaEntry[], opensOn: Opening | null): string | null {
  const entry = media.find((each) => typeof each === "object" && each.id === opensOn?.image);
  if (entry === undefined) return null;
  const focus = entryFocus(entry);
  return focus.kind === "template" ? paneOf(focus.template, focus.colour) : null;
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

/** The locator's template card's actions: the gallery's edits, and pointing the preview. */
function actionsOf(edits: GalleryEdits, onFocus: (focus: Focus) => void): TemplateActions {
  return {
    onToggleTemplate: edits.toggleTemplate,
    onAddMissingColours: edits.addMissingColours,
    onToggleSwatchSource: edits.toggleSwatchSource,
    onFocus,
  };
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
 * is chosen too (interactions.md, *Opening the editors*). A plain file has none. Only the desktop
 * has it: a phone's image page holds the layers and sample. */
function EditImage({
  media,
  index,
  onEdit,
}: {
  media: readonly MediaEntry[];
  index: number | null;
  onEdit: ((entry: string) => void) | undefined;
}) {
  const entry = index === null ? undefined : media[index];
  if (onEdit === undefined || typeof entry !== "object" || entry.id === undefined) return null;
  const id = entry.id;
  return (
    <button type="button" className="btn btn-secondary btn-sm" onClick={() => onEdit(id)}>
      <PencilSimpleIcon aria-hidden="true" />
      Edit image
    </button>
  );
}
