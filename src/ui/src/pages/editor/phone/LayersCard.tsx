import { type ReactNode, useEffect, useRef, useState } from "react";
import { ErrorText } from "../../../components/ui/ErrorText";
import { EmptyState, LoadingLine } from "../../../components/ui/EmptyState";
import { fieldsUsed } from "../../../layers/core/refs";
import type { Field } from "../../../layers/core/types";
import { ConflictNotice, EditorSaves } from "../../../layers/editor/EditorDialog";
import { CopyValues } from "../../../layers/editor/panel/CopyValues";
import { KindIcon } from "../../../layers/editor/panel/KindIcon";
import { Pictures } from "../../../layers/editor/panel/pictures";
import { ValueField } from "../../../layers/editor/panel/ValueField";
import type { LayerEditor } from "../../../layers/editor/store";
import { useLeaving } from "../../../layers/editor/useLeaving";
import { usePageUsable } from "../../../telemetry/usable";
import {
  copiesOf,
  type EditedImage,
  type LoadedLayers,
  useImageEditor,
  useImageLayers,
} from "../imageLayers";
import { Card } from "./ImagePage";

/**
 * The image page's Layers card (spec R8; plan P6): the values of the image's component copies and
 * of the listing fields it uses. It is the image editor's store and value controls without the
 * canvas, and the phone's only way into an image's layers.
 * Leaving the page (Back, another image) waits for its edits to save (`useLeaving`).
 */
export function LayersCard({
  galleryConflict,
  onEditor,
  ...image
}: EditedImage & { galleryConflict?: ReactNode }) {
  const { detail, entry } = image;
  const [editor, setEditor] = useState<LayerEditor | null>(null);
  useLeaving(editor);
  useEffect(() => {
    onEditor(editor);
    // Stepping to another image unmounts this card: its boxes go with it.
    return () => onEditor(null);
  }, [editor, onEditor]);
  const { failure, loaded } = useImageLayers(detail, entry.id);
  usePageUsable(loaded !== null);
  return (
    <Card title="Layers" className="layer-values">
      {editor !== null && (
        <div className="flex flex-wrap items-center gap-2">
          <EditorSaves editor={editor} />
        </div>
      )}
      <ConflictNotice editor={editor} />
      {galleryConflict}
      {failure && <ErrorText>{failure}</ErrorText>}
      {!failure && !loaded && <LoadingLine />}
      {loaded && <Values {...image} {...loaded} onEditor={setEditor} />}
    </Card>
  );
}

function Values(image: EditedImage & LoadedLayers) {
  const { context, components } = image;
  const { editor, state } = useImageEditor(image);
  const { layers, fields, selection } = state;
  const shown = { ...context.context, fields };
  const used = fieldsUsed(layers, fields);
  const copies = copiesOf(
    layers.filter((layer) => layer.type === "component"),
    components,
  ).filter(({ component }) => component.variables.length > 0);

  return (
    <Pictures value={{ context: shown, readOnlyReferences: true }}>
      {copies.length > 0 && (
        <p className="hint m-0">Tap a layer on the photo to find it here, or drag it to move it.</p>
      )}
      {used.length > 0 && (
        <Group title="Listing fields" hint="Shared by every image that uses them.">
          {used.map((field) => (
            <FieldValue key={field.name} field={field} editor={editor} />
          ))}
        </Group>
      )}
      {copies.map(({ copy, component, title }) => (
        <Group key={copy.id} title={title} selected={selection.includes(copy.id)}>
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

function Group({
  title,
  hint,
  selected = false,
  children,
}: {
  title: string;
  hint?: string;
  /** Tapped on the photo: marked, and scrolled to. */
  selected?: boolean;
  children: ReactNode;
}) {
  const own = useRef<HTMLElement>(null);
  useEffect(() => {
    if (selected) own.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [selected]);
  return (
    <section
      ref={own}
      aria-label={title}
      aria-current={selected ? "true" : undefined}
      className={[
        "-mx-2 flex flex-col gap-3 rounded-md border-t border-t-divider px-2 pt-3",
        selected ? "outline-2 outline-offset-0 outline-accent" : "",
      ].join(" ")}
    >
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
      <div className="flex items-center gap-[7px]">
        <KindIcon kind={field.kind} />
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
