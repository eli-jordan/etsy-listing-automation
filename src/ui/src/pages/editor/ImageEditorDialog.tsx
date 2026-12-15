import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { listingScenePreviewUrl } from "../../api/listings";
import type { Sample } from "../../api/samples";
import { SaveState } from "../../components/ui/SaveState";
import { Canvas, type Insets } from "../../layers/editor/Canvas";
import { Dock } from "../../layers/editor/Dock";
import { pictureLoader } from "../../layers/editor/assets";
import { ConflictNotice, EditorDialog } from "../../layers/editor/EditorDialog";
import { useEditorKeys } from "../../layers/editor/useEditorKeys";
import type { LayerEditor } from "../../layers/editor/store";
import { Panel } from "../../layers/editor/panel/Panel";
import { useAssetVersion } from "../../layers/editor/assetVersion";
import { mediaLabel } from "../../media";
import type { ListingDetail } from "../../types";
import { useEntryLayers } from "./entryLayers";
import {
  isMockup,
  layeredPicture,
  type LoadedLayers,
  type Mockup,
  openImageLayers,
  useImageLayers,
  useLayerContext,
} from "./imageLayers";
import { EntrySample, type EntrySampleProps } from "./SampleSelect";

const INSETS: Insets = { left: 112, right: 384, top: 64, bottom: 136 };

interface Props {
  detail: ListingDetail;
  entryId: string;
  /** A custom listing's samples; `null` until they load. */
  samples: Sample[] | null | undefined;
  onUpdate: (patch: Record<string, unknown>) => void;
  onFlush: () => void;
  /** Refresh issues and the entry's layers key before a later listing PATCH. */
  onLayersFileChanged: () => void;
  onListingChanged?: (patch: Record<string, unknown>) => void;
  onSwitch: (entry: string) => void;
  onClose: () => void;
}

/**
 * The image editor (interactions.md, *Opening the editors*; spec, *What the image editor can
 * do*): a wide dialog over the listing page for one gallery mockup. The top bar names the
 * listing and the image, says how saves stand, and chooses what a custom listing's mockup
 * prints; the strip at the left switches image; the canvas edits the layers.
 */
export function ImageEditorDialog(props: Props) {
  const { detail, entryId, onClose } = props;
  const mockups = detail.media.filter(isMockup);
  const entry = mockups.find((m) => m.id === entryId);
  const [editor, setEditor] = useState<LayerEditor | null>(null);
  const state = useEditorState(editor);

  useEffect(() => {
    if (entry === undefined) onClose();
  }, [entry, onClose]);
  if (entry === undefined) return null;

  const close = () => {
    void editor?.flush();
    onClose();
  };

  return (
    <EditorDialog
      title={detail.etsy.title || detail.name}
      label="Image editor"
      meta={
        <span className="inline-flex items-center gap-3">
          {[detail.name, entry.template, entry.colour].filter(Boolean).join(" · ")}
          {state !== null && <SaveState status={state.status} />}
        </span>
      }
      aside={<PrintedSample {...props} entry={entry} />}
      editor={editor}
      onClose={close}
    >
      <EditorArea
        key={entry.id}
        detail={detail}
        entry={entry}
        onLayersFileChanged={props.onLayersFileChanged}
        onListingChanged={(patch) => props.onListingChanged?.(patch)}
        onEditor={setEditor}
      />
      <ImageStrip detail={detail} mockups={mockups} current={entry.id} onSwitch={props.onSwitch} />
    </EditorDialog>
  );
}

function useEditorState(editor: LayerEditor | null) {
  return useSyncExternalStore(
    (listener) => editor?.subscribe(listener) ?? (() => undefined),
    () => editor?.snapshot() ?? null,
  );
}

/** The gallery's mockups down the left; picking one replaces the URL (no new history entry). */
function ImageStrip({
  detail,
  mockups,
  current,
  onSwitch,
}: {
  detail: ListingDetail;
  mockups: Mockup[];
  current: string;
  onSwitch: (entry: string) => void;
}) {
  const layers = useEntryLayers(detail.name, detail.media);
  return (
    <nav className="editor-filmstrip" aria-label="Images">
      {mockups.map((mockup) => {
        const position = detail.media.indexOf(mockup) + 1;
        const here = mockup.id === current;
        return (
          <button
            key={mockup.id}
            type="button"
            className="editor-frame"
            aria-label={mediaLabel(mockup)}
            aria-current={here ? "page" : undefined}
            onClick={() => !here && onSwitch(mockup.id)}
          >
            <img
              className="size-full object-cover"
              src={layeredPicture(detail, mockup, layers[mockup.id]?.version)}
              alt=""
              draggable={false}
            />
            <span className="editor-frame-number">{position}</span>
            {(layers[mockup.id]?.count ?? 0) > 0 && (
              <span className="editor-frame-count" title={`${layers[mockup.id]?.count} layers`}>
                {layers[mockup.id]?.count}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}

/** The canvas for one image, once its layer file, context and the components have loaded. */
function EditorArea({
  detail,
  entry,
  onLayersFileChanged,
  onListingChanged,
  onEditor,
}: {
  detail: ListingDetail;
  entry: Mockup;
  onLayersFileChanged: () => void;
  onListingChanged: (patch: Record<string, unknown>) => void;
  onEditor: (editor: LayerEditor | null) => void;
}) {
  const listing = detail.name;
  // The scene and the context follow what the saved listing prints (its sample).
  const saved = detail.modified_at ?? "";
  const { failure, loaded } = useImageLayers(detail, entry.id);
  if (failure) return <p className="app__status p-6">{failure}</p>;
  if (!loaded) return null;
  const background = listingScenePreviewUrl(
    listing,
    entry.template,
    entry.colour ?? null,
    [detail.design_content_hash, saved.replace(/\D/g, "")].filter(Boolean).join("."),
    "full",
    entry.id,
  );
  return (
    <LoadedEditor
      listing={listing}
      title={detail.etsy.title || detail.name}
      entry={entry.id}
      {...loaded}
      background={background}
      onLayersFileChanged={onLayersFileChanged}
      onListingChanged={onListingChanged}
      onEditor={onEditor}
    />
  );
}

function LoadedEditor({
  listing,
  title,
  entry,
  file,
  context,
  components,
  background,
  onLayersFileChanged,
  onListingChanged,
  onEditor,
}: LoadedLayers & {
  listing: string;
  title: string;
  entry: string;
  background: string;
  onLayersFileChanged: () => void;
  onListingChanged: (patch: Record<string, unknown>) => void;
  onEditor: (editor: LayerEditor | null) => void;
}) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [editor] = useState(() => {
    const opened = openImageLayers({
      listing,
      entry,
      file,
      context,
      onLayersFileChanged,
      onListingChanged,
    });
    const selected = params.get("selected");
    if (file.layers.some((layer) => layer.id === selected)) opened.select([String(selected)]);
    return opened;
  });
  const state = useSyncExternalStore(editor.subscribe, editor.snapshot);
  const resolvedContext = { ...context.context, fields: state.fields };
  const assetVersion = useAssetVersion();
  const load = useMemo(
    () => pictureLoader(context.assets, assetVersion),
    [context.assets, assetVersion],
  );
  const size = useSceneSize(background, load);

  useEffect(() => {
    onEditor(editor);
    return () => onEditor(null);
  }, [editor, onEditor]);

  useEditorKeys(editor);

  const editComponent = async (id: string, copy: string) => {
    const { written } = await editor.flush();
    if (!written || editor.snapshot().status.kind === "conflict") return;
    const query = new URLSearchParams({ from: `${listing}/${entry}`, selected: copy });
    navigate(`/graphic-components/${encodeURIComponent(id)}?${query.toString()}`);
  };

  if (size === null) return null;
  return (
    <>
      <Canvas
        editor={editor}
        layers={state.layers}
        selection={state.selection}
        components={components}
        context={resolvedContext}
        background={background}
        size={size}
        load={load}
        insets={INSETS}
        frameKey={entry}
        onSelect={editor.select}
        onChange={editor.change}
      >
        {(addText) => <Dock editor={editor} state={state} onText={addText} />}
      </Canvas>
      <Panel
        editor={editor}
        components={components}
        context={resolvedContext}
        background={background}
        title={title}
        size={size}
        assets={context.assets}
        load={load}
        onEditComponent={(id, copy) => void editComponent(id, copy)}
      />
      {state.status.kind === "conflict" && (
        <ConflictNotice editor={editor} message={state.status.message} />
      )}
    </>
  );
}

/** Layer coordinates are the full-size scene's pixels. */
function useSceneSize(
  background: string,
  load: (src: string) => Promise<{ width: number; height: number }>,
) {
  const [size, setSize] = useState<{ src: string; width: number; height: number } | null>(null);
  useEffect(() => {
    let live = true;
    load(background).then(
      ({ width, height }) => live && setSize({ src: background, width, height }),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [background, load]);
  return size && { width: size.width, height: size.height };
}

/** The top bar's mockup settings: the shirt colour, and on a custom listing which sample's
 * proof the mockup prints (spec, *What the image editor can do*). */
function PrintedSample(props: EntrySampleProps) {
  const { detail, entry } = props;
  const context = useLayerContext(detail, entry.id);
  const hex = context.data?.context.image?.colourHex;
  return (
    <span className="inline-flex items-center gap-2 text-sm text-ink-soft">
      <ColourDot colour={entry.colour ?? null} hex={hex} />
      {detail.kind === "custom" ? <EntrySample {...props} /> : "Prints the listing design"}
    </span>
  );
}

function ColourDot({ colour, hex }: { colour: string | null; hex: string | undefined }) {
  if (colour === null) return null;
  return (
    <span
      className="inline-block size-[18px] rounded-full border border-divider"
      style={{ background: hex ?? `var(--shirt-${colour}, var(--color-neutral-300))` }}
      title={colour}
    />
  );
}
