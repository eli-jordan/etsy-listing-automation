import { useEffect, useState, useSyncExternalStore } from "react";
import {
  type ComponentSummary,
  getLayerContext,
  getLayers,
  type LayerContext,
  type LayerFile,
  saveLayers,
} from "../../api/layers";
import { graphicComponentsQuery } from "../../api/queries";
import {
  type Clipboard,
  type KeptHistory,
  LayerEditor,
  type LayerTransport,
} from "../../layers/editor/store";
import type { Component } from "../../layers/core/types";
import { pictureFor } from "../../media";
import { queryClient, useData } from "../../shell/query";
import type { ListingDetail, MediaEntry, TemplateMediaEntry } from "../../types";
import { layersKey } from "./entryLayers";
import { imageFields } from "./imageFields";

/** A gallery mockup of a saved listing: the images that can hold layers. */
export type Mockup = TemplateMediaEntry & { id: string };

export const isMockup = (entry: MediaEntry): entry is Mockup =>
  typeof entry !== "string" && entry.id !== undefined;

/** What editing one image's layers starts from. */
export interface LoadedLayers {
  file: LayerFile;
  context: LayerContext;
  components: Component[];
}

/** An image's layer context, read again whenever the listing saves (its sample, fields). */
function contextQuery(detail: ListingDetail, entry: string) {
  return {
    queryKey: ["layer-context", detail.name, entry, detail.modified_at ?? ""],
    queryFn: () => getLayerContext(detail.name, entry),
    placeholderData: (previous: LayerContext | undefined) => previous,
  };
}

export const useLayerContext = (detail: ListingDetail, entry: string) =>
  useData(contextQuery(detail, entry));

const componentsOf = (rows: ComponentSummary[]) => rows.map((row) => row.component);

/** An image's layer file, its context and the graphic components, once all have loaded. The
 * image is read anew on opening: editing a cached file that changed since would only conflict. */
export function useImageLayers(
  detail: ListingDetail,
  entry: string,
): { failure: string; loaded: LoadedLayers | null } {
  const [opened, setOpened] = useState(false);
  const file = useData({
    queryKey: layersKey(detail.name, entry),
    queryFn: () => getLayers(detail.name, entry),
    staleTime: Infinity,
    refetchOnMount: "always",
  });
  const context = useData({ ...contextQuery(detail, entry), refetchOnMount: "always" });
  const components = useData({
    ...graphicComponentsQuery,
    select: componentsOf,
  });
  const failed = [file, context, components].find((read) => read.error)?.error;
  if (failed) return { failure: `Couldn't open this image: ${failed.message}`, loaded: null };
  // Only opening waits: a later read (the listing saved) must not close an editor in use.
  const fresh = file.isFetchedAfterMount && context.isFetchedAfterMount;
  if (fresh && !opened) setOpened(true);
  if (!(fresh || opened) || !file.data || !context.data || !components.data)
    return { failure: "", loaded: null };
  return {
    failure: "",
    loaded: { file: file.data, context: context.data, components: components.data },
  };
}

/** The gallery's mockup `entryId`; once it is gone, what shows it closes. */
export function useMockup(detail: ListingDetail, entryId: string, onClose: () => void) {
  const entry = detail.media.filter(isMockup).find((mockup) => mockup.id === entryId);
  useEffect(() => {
    if (entry === undefined) onClose();
  }, [entry, onClose]);
  return entry;
}

/** One image being edited, and who hears of it. */
export interface EditedImage {
  detail: ListingDetail;
  entry: Mockup;
  /** The image's layers or the listing's fields changed on disk: read the listing again. */
  onSaved: () => void;
  onEditor: (editor: LayerEditor | null) => void;
}

/** What outlives each image's editor while the dialog is open: the copied layers, and the undo
 * histories by entry id. */
export interface KeptEdits {
  clipboard: Clipboard;
  histories: Map<string, KeptHistory | null>;
}

/** The image's editor with its state, opened once and shown to `onEditor` while it is mounted. */
export function useImageEditor(
  image: EditedImage & LoadedLayers,
  selected?: string | null,
  kept?: KeptEdits,
) {
  const { file, onEditor } = image;
  const { id } = image.entry;
  const [editor] = useState(() => {
    const opened = openImageLayers(image, kept);
    opened.select(file.layers.map((layer) => layer.id).filter((id) => id === selected));
    return opened;
  });
  useEffect(() => {
    onEditor(editor);
    return () => {
      onEditor(null);
      kept?.histories.set(id, editor.history);
    };
  }, [editor, onEditor, kept, id]);
  return { editor, state: useSyncExternalStore(editor.subscribe, editor.snapshot) };
}

/** The editor over one image's layers and the listing's fields, saving both to the server. */
function openImageLayers(
  {
    detail: { name: listing },
    entry: { id: entry },
    file,
    context,
    onSaved,
  }: EditedImage & LoadedLayers,
  kept?: KeptEdits,
): LayerEditor {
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
    onSaved,
  };
  const fields = context.context.fields ?? [];
  const history = kept?.histories.get(entry);
  return new LayerEditor(file, transport, {
    ...(kept ? { clipboard: kept.clipboard } : {}),
    ...(history ? { history } : {}),
    fields: { initial: fields, transport: imageFields(listing, entry, fields) },
  });
}

/** A mockup's small picture, whose URL changes with everything it shows. */
export function layeredPicture(
  detail: ListingDetail,
  mockup: Mockup,
  layersVersion: string | undefined,
): string {
  const version = [
    detail.design_content_hash,
    layersVersion,
    mockup.sample?.id,
    mockup.sample?.proof,
    mockup.layers ? detail.modified_at : null,
  ]
    .filter(Boolean)
    .join(".");
  return pictureFor(mockup, { listing: detail.name, version }, "tile", detail.name);
}
