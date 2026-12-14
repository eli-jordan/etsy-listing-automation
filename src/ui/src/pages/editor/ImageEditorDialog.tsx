import { ArrowsInIcon } from "@phosphor-icons/react/dist/csr/ArrowsIn";
import { ArrowsOutIcon } from "@phosphor-icons/react/dist/csr/ArrowsOut";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { modelInfo } from "../../api/customListings";
import {
  getLayerContext,
  getLayers,
  type LayerContext,
  type LayerFile,
  listGraphicComponents,
  saveLayers,
} from "../../api/layers";
import { listingScenePreviewUrl } from "../../api/listings";
import type { Sample } from "../../api/samples";
import { WideDialog } from "../../components/WideDialog";
import { SaveState } from "../../components/ui/SaveState";
import { Canvas, type Insets } from "../../layers/editor/Canvas";
import { Dock } from "../../layers/editor/Dock";
import { pictureLoader } from "../../layers/editor/assets";
import { commandFor, run } from "../../layers/editor/keys";
import { LayerEditor, type LayerTransport } from "../../layers/editor/store";
import { Panel } from "../../layers/editor/panel/Panel";
import { useAssetVersion } from "../../layers/editor/assetVersion";
import type { Component } from "../../layers/core/types";
import { mediaLabel, pictureFor } from "../../media";
import { queryClient, useData } from "../../shell/query";
import type { ListingDetail, MediaEntry, TemplateMediaEntry } from "../../types";
import { layersKey, useEntryLayers } from "./entryLayers";
import { imageFields } from "./imageFields";
import { useFullScreen } from "../../layers/editor/useFullScreen";
import "../../layers/editor/chrome.css";
import {
  type SampleChoice,
  choiceValue,
  missingChoice,
  parseChoice,
  proofLabel,
} from "./gallerySamples";

type Mockup = TemplateMediaEntry & { id: string };
const isMockup = (entry: MediaEntry): entry is Mockup =>
  typeof entry !== "string" && entry.id !== undefined;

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
  const [full, toggleFull] = useFullScreen();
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
  const escape = () => {
    if (state !== null && state.tool !== "select") editor?.setTool("select");
    else if (state !== null && state.selection.length > 0) editor?.select([]);
    else close();
  };

  return (
    <WideDialog
      title={detail.etsy.title || detail.name}
      label="Image editor"
      meta={
        <span className="inline-flex items-center gap-3">
          {[detail.name, entry.template, entry.colour].filter(Boolean).join(" · ")}
          {state !== null && <SaveState status={state.status} />}
        </span>
      }
      aside={
        <>
          <PrintedSample {...props} entry={entry} />
          <button
            type="button"
            className="btn-icon"
            aria-label={full ? "Leave full screen" : "Full screen"}
            aria-pressed={full}
            onClick={toggleFull}
          >
            {full ? <ArrowsInIcon aria-hidden="true" /> : <ArrowsOutIcon aria-hidden="true" />}
          </button>
        </>
      }
      footer={null}
      full={full}
      className={full ? "" : "image-editor-dialog"}
      flush
      onClose={close}
      onEscape={escape}
    >
      <div className="layer-editor-chrome layer-editor-host absolute inset-0">
        <EditorArea
          key={entry.id}
          detail={detail}
          entry={entry}
          onLayersFileChanged={props.onLayersFileChanged}
          onListingChanged={(patch) => props.onListingChanged?.(patch)}
          onEditor={setEditor}
        />
        <ImageStrip
          detail={detail}
          mockups={mockups}
          current={entry.id}
          onSwitch={props.onSwitch}
        />
      </div>
    </WideDialog>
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
              src={pictureFor(
                mockup,
                {
                  listing: detail.name,
                  version: [
                    detail.design_content_hash,
                    layers[mockup.id]?.version,
                    mockup.sample?.id,
                    mockup.sample?.proof,
                    mockup.layers ? detail.modified_at : null,
                  ]
                    .filter(Boolean)
                    .join("."),
                },
                "tile",
                detail.name,
              )}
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

/** An image's layer context, read again whenever the listing saves (its sample, fields). */
function contextQuery(detail: ListingDetail, entry: string) {
  return {
    queryKey: ["layer-context", detail.name, entry, detail.modified_at ?? ""],
    queryFn: () => getLayerContext(detail.name, entry),
    placeholderData: (previous: LayerContext | undefined) => previous,
  };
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
  const file = useData({
    queryKey: layersKey(listing, entry.id),
    queryFn: () => getLayers(listing, entry.id),
    staleTime: Infinity,
  });
  const context = useData(contextQuery(detail, entry.id));
  const components = useData({
    queryKey: ["graphic-components"],
    queryFn: async () => (await listGraphicComponents()).map((c) => c.component),
  });
  const failed = [file, context, components].find((read) => read.error)?.error;
  if (failed)
    return <p className="app__status p-6">{`Couldn't open this image: ${failed.message}`}</p>;
  if (!file.data || !context.data || !components.data) return null;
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
      file={file.data}
      context={context.data}
      components={components.data}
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
}: {
  listing: string;
  title: string;
  entry: string;
  file: LayerFile;
  context: LayerContext;
  components: Component[];
  background: string;
  onLayersFileChanged: () => void;
  onListingChanged: (patch: Record<string, unknown>) => void;
  onEditor: (editor: LayerEditor | null) => void;
}) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [editor] = useState(() => {
    const transport: LayerTransport = {
      save: async (layers, version) => {
        const saved = await saveLayers(listing, entry, layers, version);
        queryClient.setQueryData(layersKey(listing, entry), saved);
        return saved;
      },
      load: async () => {
        const fresh = await getLayers(listing, entry);
        queryClient.setQueryData(layersKey(listing, entry), fresh);
        return fresh;
      },
      onSaved: onLayersFileChanged,
    };
    const fields = context.context.fields ?? [];
    const opened = new LayerEditor(file, transport, undefined, undefined, {
      initial: fields,
      transport: imageFields(listing, entry, fields, onListingChanged),
    });
    const selected = params.get("selected");
    if (selected) opened.select([selected]);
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

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const command = commandFor(event);
      // Escape is the dialog's: it deselects first, then closes.
      if (command === null || command === "deselect") return;
      event.preventDefault();
      run(editor, command);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editor]);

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
        onEditComponent={(id, copy) => {
          void editor.flush().then((result) => {
            if (!result.written) return;
            const query = new URLSearchParams({ from: `${listing}/${entry}`, selected: copy });
            navigate(`/graphic-components/${encodeURIComponent(id)}?${query.toString()}`);
          });
        }}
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

function ConflictNotice({ editor, message }: { editor: LayerEditor; message: string }) {
  return (
    <div
      className="absolute top-4 right-[384px] left-[108px] mx-auto flex w-fit max-w-[640px] items-center gap-3 rounded-md border border-warning bg-surface px-4 py-2 text-sm [box-shadow:var(--shadow-md)]"
      role="alert"
    >
      <span>{message}</span>
      <button
        type="button"
        className="btn btn-primary btn-sm shrink-0"
        onClick={() => void editor.keepMine()}
      >
        Keep mine
      </button>
      <button
        type="button"
        className="btn btn-secondary btn-sm shrink-0"
        onClick={() => void editor.takeTheirs()}
      >
        Use theirs
      </button>
    </div>
  );
}

/** The top bar's mockup settings: the shirt colour, and on a custom listing which sample's
 * proof the mockup prints (spec, *What the image editor can do*). */
function PrintedSample({ detail, entry, samples, onUpdate, onFlush }: Props & { entry: Mockup }) {
  const context = useData(contextQuery(detail, entry.id));
  const hex = context.data?.context.image?.colourHex;
  return (
    <span className="inline-flex items-center gap-2 text-sm text-ink-soft">
      <ColourDot colour={entry.colour ?? null} hex={hex} />
      {detail.kind === "custom" ? (
        <label className="inline-flex items-center gap-2">
          Sample
          <SampleSelect
            choice={entry.sample ?? null}
            samples={samples ?? []}
            onChoose={(choice) => {
              onUpdate({
                media: detail.media.map((m) => (m === entry ? { ...entry, sample: choice } : m)),
              });
              onFlush();
            }}
          />
        </label>
      ) : (
        "Prints the listing design"
      )}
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

/** Every proof of every sample, grouped by sample. A choice that names no proof any more stays
 * shown, disabled, saying why. */
export function SampleSelect({
  choice,
  samples,
  onChoose,
}: {
  choice: SampleChoice | null;
  samples: readonly Sample[];
  onChoose: (choice: SampleChoice) => void;
}) {
  const made = samples.filter((sample) => sample.proofs.length > 0);
  const missing = choice === null ? null : missingChoice(choice, samples);
  const value = choice === null ? "" : choiceValue(choice);
  const placeholder = choice === null ? emptyText(made.length) : missing;
  return (
    <select
      className={[
        "sample-picker max-w-[240px]",
        placeholder !== null ? "border-danger text-danger" : "",
      ].join(" ")}
      value={value}
      disabled={made.length === 0}
      onChange={(event) => {
        const picked = parseChoice(event.target.value);
        if (picked !== null) onChoose(picked);
      }}
    >
      {placeholder !== null && (
        <option value={value} disabled>
          {placeholder}
        </option>
      )}
      {made.map((sample) => (
        <optgroup key={sample.id} label={sample.label}>
          {sample.proofs.map((proof, index) => (
            <option key={proof.id} value={choiceValue({ id: sample.id, proof: proof.id })}>
              {`${sample.label} · ${proofLabel(index, modelInfo(proof.model).label)}`}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

function emptyText(made: number): string {
  return made === 0 ? "No sample proofs yet" : "Choose a sample";
}
