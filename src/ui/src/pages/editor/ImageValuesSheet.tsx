import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ErrorText } from "../../components/ui/ErrorText";
import { EmptyState, LoadingLine } from "../../components/ui/EmptyState";
import { SaveState } from "../../components/ui/SaveState";
import type { ListingSave } from "../../hooks/listingAutosave";
import { fieldsUsed } from "../../layers/core/refs";
import type { Component, Copy, Field } from "../../layers/core/types";
import { ConflictNotice } from "../../layers/editor/EditorDialog";
import { CopyValues } from "../../layers/editor/panel/CopyValues";
import { Pictures } from "../../layers/editor/panel/pictures";
import { ValueField } from "../../layers/editor/panel/ValueField";
import type { LayerEditor } from "../../layers/editor/store";
import { mediaLabel } from "../../media";
import { PANEL } from "../../phone/GlassDetail";
import { PhoneSheet } from "../../phone/PhoneSheet";
import type { ListingDetail } from "../../types";
import { useEntryLayers } from "./entryLayers";
import {
  isMockup,
  layeredPicture,
  type LoadedLayers,
  type Mockup,
  openImageLayers,
  useImageLayers,
} from "./imageLayers";
import { EntrySample, type EntrySampleProps } from "./SampleSelect";
import { SaveMeta } from "./saveMeta";

interface Props extends Omit<EntrySampleProps, "entry"> {
  entryId: string;
  /** Where the listing's own saves stand: the Sample select's. */
  save: ListingSave | undefined;
  onLayersFileChanged: () => void;
  onListingChanged: (patch: Record<string, unknown>) => void;
  onClose: () => void;
}

/**
 * The phone's way into an image's layers (interactions.md, *Phone*): the values of its
 * component copies and of the listing fields it uses, and on a custom listing its sample. It is
 * the image editor's store and value controls without the canvas.
 */
export function ImageValuesSheet(props: Props) {
  const { detail, entryId, onClose } = props;
  const entry = detail.media.filter(isMockup).find((mockup) => mockup.id === entryId);
  const [editor, setEditor] = useState<LayerEditor | null>(null);
  const { open, close } = useClosing(editor, onClose);

  useEffect(() => {
    if (entry === undefined) onClose();
  }, [entry, onClose]);
  if (entry === undefined) return null;

  return (
    <PhoneSheet
      open={open}
      title={`Values for ${mediaLabel(entry)}`}
      onClose={() => void close()}
      className="layer-values"
    >
      <SheetBody {...props} entry={entry} editor={editor} onEditor={setEditor} />
    </PhoneSheet>
  );
}

/** Closing hides the sheet at once and saves what is waiting. Edits that can't be saved bring it
 * back, saying why; closing it again gives them up. */
function useClosing(editor: LayerEditor | null, onClose: () => void) {
  const [open, setOpen] = useState(true);
  const warned = useRef(false);
  useEffect(() => {
    if (editor === null) return;
    const stop = editor.subscribe(() => {
      if (editor.snapshot().status.kind === "saved") warned.current = false;
    });
    return () => {
      stop();
      void editor.flush();
    };
  }, [editor]);
  const close = async () => {
    if (editor === null) return onClose();
    setOpen(false);
    const { written } = await editor.flush();
    const unsaved = !written || editor.snapshot().status.kind === "conflict";
    if (!unsaved || warned.current) return onClose();
    warned.current = true;
    setOpen(true);
  };
  return { open, close };
}

function SheetBody({
  editor,
  onEditor,
  ...props
}: Props & {
  entry: Mockup;
  editor: LayerEditor | null;
  onEditor: (editor: LayerEditor | null) => void;
}) {
  const { detail, entry } = props;
  const { failure, loaded } = useImageLayers(detail, entry.id, { fresh: true });
  const layers = useEntryLayers(detail.name, [entry]);
  return (
    <>
      <div className="sticky top-[25px] z-1 -mx-4 flex flex-col gap-2 bg-bg px-4 pb-2">
        <div className="flex items-center gap-3">
          <img
            className="size-[72px] flex-none rounded-md bg-neutral-200 object-cover"
            src={layeredPicture(detail, entry, layers[entry.id]?.version)}
            alt=""
          />
          <Standing editor={editor} listing={detail.name} save={props.save} />
        </div>
        {editor !== null && <Conflict editor={editor} />}
      </div>
      {detail.kind === "custom" && (
        <div className={PANEL}>
          <EntrySample {...props} />
        </div>
      )}
      {failure && <ErrorText>{failure}</ErrorText>}
      {!failure && !loaded && <LoadingLine />}
      {loaded && <Values {...props} {...loaded} onEditor={onEditor} />}
    </>
  );
}

/** Where saves stand: the listing's failure (its sample) before the layers' own state. */
function Standing({
  editor,
  listing,
  save,
}: {
  editor: LayerEditor | null;
  listing: string;
  save: ListingSave | undefined;
}) {
  const status = useEditorState(editor)?.status ?? { kind: "idle" };
  if (save?.kind === "save-failed" || save?.kind === "unsaved")
    return <SaveMeta save={save} name={listing} phone />;
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
      <SaveState status={status} onRetry={() => void editor?.flush()} />
    </div>
  );
}

function Conflict({ editor }: { editor: LayerEditor }) {
  const status = useEditorState(editor)?.status;
  return status?.kind === "conflict" ? (
    <ConflictNotice editor={editor} message={status.message} />
  ) : null;
}

function useEditorState(editor: LayerEditor | null) {
  return useSyncExternalStore(
    (listener) => editor?.subscribe(listener) ?? (() => undefined),
    () => editor?.snapshot() ?? null,
  );
}

function Values({
  detail,
  entry,
  file,
  context,
  components,
  onLayersFileChanged,
  onListingChanged,
  onEditor,
}: LoadedLayers & {
  detail: ListingDetail;
  entry: Mockup;
  onLayersFileChanged: () => void;
  onListingChanged: (patch: Record<string, unknown>) => void;
  onEditor: (editor: LayerEditor | null) => void;
}) {
  const [editor] = useState(() =>
    openImageLayers({
      listing: detail.name,
      entry: entry.id,
      file,
      context,
      onLayersFileChanged,
      onListingChanged,
    }),
  );
  useEffect(() => {
    onEditor(editor);
    return () => onEditor(null);
  }, [editor, onEditor]);
  const { layers, fields } = useSyncExternalStore(editor.subscribe, editor.snapshot);
  const shown = { ...context.context, fields };
  const used = fieldsUsed(layers, fields);
  const copies = copiesOf(
    layers.filter((layer) => layer.type === "component"),
    components,
  );

  return (
    <Pictures value={{ context: shown, assets: context.assets, readOnlyReferences: true }}>
      {used.length > 0 && (
        <Group title="Listing fields" hint="Shared by every image that uses them.">
          {used.map((field) => (
            <FieldValue key={field.name} field={field} editor={editor} />
          ))}
        </Group>
      )}
      {copies.map(({ copy, component, title }) => (
        <Group key={copy.id} title={title}>
          <CopyValues editor={editor} copy={copy} component={component} context={shown} />
        </Group>
      ))}
      {layers.length > 0 && used.length + copies.length === 0 && (
        <EmptyState>
          This image’s layers have no values to change here. Edit them on desktop.
        </EmptyState>
      )}
    </Pictures>
  );
}

/** The image's copies top first, numbered when it holds several of one component. */
function copiesOf(copies: Copy[], components: Component[]) {
  return [...copies].reverse().flatMap((copy, index, all) => {
    const component = components.find((c) => c.id === copy.component);
    if (component === undefined || component.variables.length === 0) return [];
    const same = (other: Copy) => other.component === copy.component;
    const number = all.slice(0, index + 1).filter(same).length;
    const title = all.filter(same).length > 1 ? `${component.name} ${number}` : component.name;
    return [{ copy, component, title }];
  });
}

function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className={PANEL} aria-label={title}>
      <div>
        <h3 className="m-0 font-body text-base font-bold">{title}</h3>
        {hint && <p className="hint m-0">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function FieldValue({ field, editor }: { field: Field; editor: LayerEditor }) {
  return (
    <div className="editor-copy-value">
      <div className="flex items-center">
        <span>{field.label}</span>
      </div>
      <ValueField
        label={field.label}
        kind={field.kind}
        value={field.value}
        where="field"
        onChange={(value) => editor.setFieldValue(field.name, value)}
      />
    </div>
  );
}
