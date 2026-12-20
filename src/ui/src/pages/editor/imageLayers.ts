import { useEffect, useState, useSyncExternalStore } from "react";
import {
  type ComponentSummary,
  getLayerContext,
  getLayers,
  type LayerContext,
  type LayerFile,
} from "../../api/layers";
import { graphicComponentDefinitionsQuery } from "../../api/queries";
import { type Clipboard, type KeptHistory, LayerEditor } from "../../layers/editor/store";
import type { Component, Copy } from "../../layers/core/types";
import { useData } from "../../shell/query";
import type { CanvasMediaEntry, ListingDetail, MediaEntry, TemplateMediaEntry } from "../../types";
import { layersKey } from "./entryLayers";
import { ImageDocument } from "./imageDocument";

/** A saved gallery image that can hold layers: a mockup, or a canvas drawn by its layers alone. */
export type EditableImage = (TemplateMediaEntry & { id: string }) | CanvasMediaEntry;

export const isEditable = (entry: MediaEntry): entry is EditableImage =>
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

export const componentsOf = (rows: ComponentSummary[]) => rows.map((row) => row.component);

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
    ...graphicComponentDefinitionsQuery,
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

/** The gallery's image `entryId`; once it is gone, what shows it closes. */
export function useEditableImage(detail: ListingDetail, entryId: string, onClose: () => void) {
  const entry = detail.media.filter(isEditable).find((mockup) => mockup.id === entryId);
  useEffect(() => {
    if (entry === undefined) onClose();
  }, [entry, onClose]);
  return entry;
}

/** One image being edited, and who hears of it. */
export interface EditedImage {
  detail: ListingDetail;
  entry: EditableImage;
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
  const history = kept?.histories.get(entry);
  return new LayerEditor(
    new ImageDocument(listing, entry, file, context.context.fields ?? [], onSaved),
    {
      ...(kept ? { clipboard: kept.clipboard, image: entry } : {}),
      ...(history ? { history } : {}),
    },
  );
}

/** The image's copies top first, each named by its component, numbered when the image holds
 * several of one. */
export function copiesOf(copies: Copy[], components: readonly Component[]) {
  return [...copies].reverse().flatMap((copy, index, all) => {
    const component = components.find((c) => c.id === copy.component);
    if (component === undefined) return [];
    const same = (other: Copy) => other.component === copy.component;
    const number = all.slice(0, index + 1).filter(same).length;
    const title = all.filter(same).length > 1 ? `${component.name} ${number}` : component.name;
    return [{ copy, component, title }];
  });
}
