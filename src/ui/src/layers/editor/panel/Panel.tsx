import { type RefObject, useState, useSyncExternalStore } from "react";
import type { Box } from "../gestures";
import { Chip } from "../../../components/ui/Chip";
import type { Component, Context, Copy } from "../../core/types";
import type { LayerEditor } from "../store";
import { LayersSection } from "./LayersSection";
import { PanelHead, Section } from "./controls";
import { CopyLayout } from "./CopyLayout";
import { CopyValues } from "./CopyValues";
import { ElementPanel } from "./ElementPanel";
import { Arrange, MultiPanel } from "./Arrange";
import { Library } from "./Library";
import { Pictures } from "./pictures";
import type { LoadImage } from "../../core/build";
import { FieldsSection } from "./FieldsSection";
import { ComponentSection } from "./ComponentSection";

export interface PanelProps {
  editor: LayerEditor;
  components: Component[];
  context: Context;
  background?: string;
  title: string;
  size: { width: number; height: number };
  load: LoadImage;
  visible: RefObject<Box>;
  onEditComponent?: (id: string, copy: string) => void;
}

export function Panel(props: PanelProps) {
  const { editor, components, context } = props;
  const state = useSyncExternalStore(editor.subscribe, editor.snapshot);
  const selected = state.layers.filter((layer) => state.selection.includes(layer.id));
  const only = selected.length === 1 ? selected[0] : undefined;
  const groupId = only?.groupId;
  const singletonGroup =
    groupId !== undefined && state.layers.filter((layer) => layer.groupId === groupId).length === 1;
  let content = (
    <>
      {state.component ? (
        <ComponentSection editor={editor} component={state.component} />
      ) : (
        <>
          <PanelHead title={props.title} />
          <FieldsSection editor={editor} />
        </>
      )}
      <LayersSection {...props} />
    </>
  );
  if (selected.length === 0 && !["select", "shape"].includes(state.tool))
    content = <Library {...props} tool={state.tool} />;
  if (only?.type === "component")
    content = (
      <CopyPanel
        key={only.id}
        copy={only}
        components={components}
        context={context}
        editor={editor}
        {...(props.onEditComponent ? { onEdit: props.onEditComponent } : {})}
      />
    );
  else if (only)
    content = <ElementPanel key={only.id} element={only} context={context} editor={editor} />;
  if (selected.length > 1 || singletonGroup)
    content = <MultiPanel editor={editor} selected={selected} />;
  return (
    <Pictures value={{ context, restricted: state.component !== undefined }}>
      <aside aria-label="Layer settings" className="editor-panel">
        {content}
        {selected.length > 0 && <Arrange editor={editor} selected={selected} />}
      </aside>
    </Pictures>
  );
}

function CopyPanel({
  copy,
  components,
  context,
  editor,
  onEdit,
}: {
  copy: Copy;
  components: Component[];
  context: Context;
  editor: LayerEditor;
  onEdit?: (id: string, copy: string) => void;
}) {
  const [detaching, setDetaching] = useState(false);
  const component = components.find((item) => item.id === copy.component);
  if (!component) return <PanelHead title="Missing component" onClose={() => editor.select([])} />;
  return (
    <>
      <PanelHead
        title={component.name}
        chip={<Chip>Linked</Chip>}
        onClose={() => editor.select([])}
      />
      <Section title="Values">
        <CopyValues editor={editor} copy={copy} component={component} context={context} />
        {component.variables.length > 0 && (
          <p className="hint editor-share-hint">
            To share a value across images, point it at a listing field.
          </p>
        )}
      </Section>
      <Section title="Component">
        <a
          className="btn btn-secondary"
          href={`/graphic-components/${encodeURIComponent(component.id)}`}
          onClick={(event) => {
            if (onEdit) {
              event.preventDefault();
              onEdit(component.id, copy.id);
            }
          }}
        >
          Edit component
        </a>
        {detaching ? (
          <div className="flex flex-col gap-2 text-sm">
            <p>
              Detach this copy into independent parts? It stops following changes to{" "}
              {component.name}.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setDetaching(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => editor.detach(copy.id, component, context)}
              >
                Detach
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className="btn btn-ghost" onClick={() => setDetaching(true)}>
            Detach…
          </button>
        )}
      </Section>
      <CopyLayout editor={editor} copy={copy} component={component} />
    </>
  );
}
