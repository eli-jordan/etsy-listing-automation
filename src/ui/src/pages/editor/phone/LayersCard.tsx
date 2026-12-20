import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { SquareIcon } from "@phosphor-icons/react/dist/csr/Square";
import { StickerIcon } from "@phosphor-icons/react/dist/csr/Sticker";
import { UserFocusIcon } from "@phosphor-icons/react/dist/csr/UserFocus";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { ErrorText } from "../../../components/ui/ErrorText";
import { EmptyState, LoadingLine } from "../../../components/ui/EmptyState";
import { fieldsUsed } from "../../../layers/core/refs";
import type { Component, Context, Copy, Element, Field, Layer } from "../../../layers/core/types";
import { ConflictNotice, EditorSaves } from "../../../layers/editor/EditorDialog";
import { copyLayout } from "../../../layers/editor/panel/layoutChanges";
import { CopyValues } from "../../../layers/editor/panel/CopyValues";
import { Slider } from "../../../layers/editor/panel/controls";
import { KindIcon } from "../../../layers/editor/panel/KindIcon";
import { Pictures } from "../../../layers/editor/panel/pictures";
import { ValueField } from "../../../layers/editor/panel/ValueField";
import { layerName } from "../../../layers/editor/layerList";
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
import { words } from "../../../words";

/**
 * The image page's Layers card (spec R8; plan P6; seller review): one row per layer, top first,
 * which opens to the listing fields it uses, its copy's values, and its Size and Tilt. It is the image editor's store and value controls without the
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
  const copies = copiesOf(
    layers.filter((layer) => layer.type === "component"),
    components,
  );
  const rows = [...layers].reverse().flatMap<Row>((layer) => {
    if (layer.type !== "component")
      return [{ layer, title: elementName(layer, components, shown) }];
    const found = copies.find(({ copy }) => copy.id === layer.id);
    return found === undefined ? [] : [{ layer, ...found }];
  });
  // The open row is the selected layer, so a box tapped on the photo opens its row.
  const open = selection.length === 1 ? selection[0] : undefined;

  return (
    <Pictures value={{ context: shown, readOnlyReferences: true }}>
      {rows.length > 0 ? (
        <p className="hint m-0">Tap a layer on the photo to open it here, or drag it to move it.</p>
      ) : (
        <EmptyState>This image has no layers yet. Add them on desktop.</EmptyState>
      )}
      {rows.map((row) => (
        <LayerRow
          key={row.layer.id}
          title={row.title}
          icon={iconOf(row.layer)}
          open={open === row.layer.id}
          onToggle={() => editor.select(open === row.layer.id ? [] : [row.layer.id])}
        >
          {fieldsUsed([row.layer], fields).map((field) => (
            <FieldValue key={field.name} field={field} editor={editor} />
          ))}
          {"component" in row ? (
            <>
              <CopyValues
                editor={editor}
                copy={row.layer}
                component={row.component}
                context={shown}
              />
              <CopySize editor={editor} copy={row.layer} component={row.component} />
            </>
          ) : (
            <ElementSize editor={editor} element={row.layer} />
          )}
        </LayerRow>
      ))}
    </Pictures>
  );
}

/** A layer's row: a copy with its component, or a free layer. */
type Row =
  | { layer: Copy; title: string; copy: Copy; component: Component }
  | { layer: Element; title: string };

/** A free layer's name as the desktop's layer list gives it, a file name read as words. */
function elementName(layer: Layer, components: readonly Component[], context: Context): string {
  const name = layerName(layer, components, context);
  return layer.type === "image" || layer.type === "art" ? words(name) : name;
}

function iconOf(layer: Layer): ReactNode {
  if (layer.type === "component") return <UserFocusIcon size={20} aria-hidden="true" />;
  if (layer.type === "text") return <KindIcon kind="text" />;
  if (layer.type === "shape") return <SquareIcon size={20} aria-hidden="true" />;
  return <StickerIcon size={20} aria-hidden="true" />;
}

/** One layer: a row that opens to its values, its size and its tilt. */
function LayerRow({
  title,
  icon,
  open,
  onToggle,
  children,
}: {
  title: string;
  icon: ReactNode;
  /** Opened here or tapped on the photo: marked, and scrolled to. */
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const own = useRef<HTMLElement>(null);
  const body = useId();
  useEffect(() => {
    if (open) own.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [open]);
  return (
    <section
      ref={own}
      aria-label={title}
      aria-current={open ? "true" : undefined}
      className={[
        "flex flex-col rounded-[16px] border bg-bg",
        open ? "border-2 border-accent" : "border-divider",
      ].join(" ")}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={body}
        className="flex min-h-[48px] items-center gap-3 px-3 text-left font-body text-md text-text [border:none] [background:none]"
        onClick={onToggle}
      >
        <span className="flex flex-none text-ink-soft">{icon}</span>
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {open ? (
          <CaretDownIcon className="flex-none text-ink-faint" aria-hidden="true" />
        ) : (
          <CaretRightIcon className="flex-none text-ink-faint" aria-hidden="true" />
        )}
      </button>
      {open && (
        <div id={body} className="flex flex-col gap-3 px-3 pb-3">
          {children}
        </div>
      )}
    </section>
  );
}

/** A copy's Size (its scale) and Tilt (its rotation), as the desktop's Layout changes them. */
function CopySize({
  editor,
  copy,
  component,
}: {
  editor: LayerEditor;
  copy: Copy;
  component: Component;
}) {
  const { resize, rotate } = copyLayout(editor, copy, component.size);
  return (
    <>
      <LabelledSlider
        label="Size"
        value={Math.round((copy.scale ?? 1) * 100)}
        min={10}
        max={300}
        unit="%"
        onChange={(next) => resize(next / 100)}
      />
      <LabelledSlider
        label="Tilt"
        value={Math.round(copy.rotation ?? 0)}
        min={-180}
        max={180}
        unit="°"
        onChange={rotate}
      />
    </>
  );
}

/** A free layer's Size (its width, keeping its shape) and Tilt. */
function ElementSize({ editor, element }: { editor: LayerEditor; element: Element }) {
  const set = (change: Partial<Element>) =>
    editor.change(
      { [element.id]: change },
      { merge: `${element.id}.${Object.keys(change).join()}` },
    );
  const { width, height, rotation } = element;
  return (
    <>
      {typeof width === "number" && typeof height === "number" && width > 0 && (
        <LabelledSlider
          label="Size"
          value={Math.round(width)}
          min={8}
          max={Math.max(2000, Math.round(width))}
          unit="px"
          onChange={(next) => {
            const across = Math.max(8, next);
            set({ width: across, height: Math.round((height * across * 100) / width) / 100 });
          }}
        />
      )}
      <LabelledSlider
        label="Tilt"
        value={Math.round(typeof rotation === "number" ? rotation : 0)}
        min={-180}
        max={180}
        unit="°"
        onChange={(next) => set({ rotation: Math.min(180, Math.max(-180, next)) })}
      />
    </>
  );
}

function LabelledSlider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  unit: string;
  onChange: (value: number) => void;
}) {
  return (
    <div className="editor-copy-value [&_input]:min-h-[44px]">
      <span>{props.label}</span>
      <Slider {...props} step={1} />
    </div>
  );
}

/** A listing field a layer uses: every image that uses it shows the same value. */
function FieldValue({ field, editor }: { field: Field; editor: LayerEditor }) {
  return (
    <div className="editor-copy-value">
      <div className="flex items-center gap-[7px]">
        <KindIcon kind={field.kind} />
        <span className="min-w-0 flex-1 truncate">{field.label}</span>
        <span className="text-sm text-ink-faint">listing field · every image</span>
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
