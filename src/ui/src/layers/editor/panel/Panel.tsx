import { useState, useSyncExternalStore } from "react";
import { Chip } from "../../../components/ui/Chip";
import type { Component, Context, Copy } from "../../core/types";
import { variableValue } from "../../core/resolve";
import type { LayerEditor } from "../store";
import { LayersSection } from "./LayersSection";
import { PanelHead, Section } from "./controls";
import { ValueField } from "./ValueField";
import { ElementPanel } from "./ElementPanel";
import { Arrange, MultiPanel } from "./Arrange";
import { readable } from "../layerList";
import { isRef } from "../../core/refs";
import { Library } from "./Library";
import { Pictures } from "./pictures";
import type { LoadImage } from "../../core/build";

export interface PanelProps {
  editor: LayerEditor;
  components: Component[];
  context: Context;
  background: string;
  title: string;
  size?: { width: number; height: number };
  assets?: Record<string, string>;
  load?: LoadImage;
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
      <PanelHead title={props.title} />
      <Section title="Listing fields">
        {(context.fields ?? []).map((field) => (
          <div key={field.name} className="rounded-md border border-divider p-3 text-sm">
            <div className="font-semibold">{field.label}</div>
            <div className="mt-1 text-ink-soft">{readable(field.value, context)}</div>
          </div>
        ))}
        {!context.fields?.length && <p className="hint">No listing fields yet.</p>}
      </Section>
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
      />
    );
  else if (only)
    content = <ElementPanel key={only.id} element={only} context={context} editor={editor} />;
  if (selected.length > 1 || singletonGroup)
    content = <MultiPanel editor={editor} selected={selected} />;
  return (
    <Pictures value={{ context, assets: props.assets ?? {} }}>
      <aside
        aria-label="Layer settings"
        className="absolute top-4 right-4 max-h-[calc(100%-32px)] w-[352px] overflow-y-auto rounded-lg bg-surface [box-shadow:var(--shadow-md)]"
      >
        {content}
        {selected.length > 0 && <Arrange editor={editor} />}
      </aside>
    </Pictures>
  );
}

function CopyPanel({
  copy,
  components,
  context,
  editor,
}: {
  copy: Copy;
  components: Component[];
  context: Context;
  editor: LayerEditor;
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
        {component.variables.map((variable) => {
          const result = variableValue(component, copy.values ?? {}, variable.name, context);
          const value = result.own ? copy.values?.[variable.name] : variable.default;
          return (
            <div
              key={variable.name}
              className="flex flex-col gap-2 rounded-md border border-divider p-3"
            >
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="font-semibold">{variable.label}</span>
                {result.own ? (
                  <button
                    type="button"
                    className="btn-link text-xs"
                    aria-label={`Reset ${variable.label} to default`}
                    onClick={() => editor.setValue(copy.id, variable.name, undefined)}
                  >
                    Default
                  </button>
                ) : (
                  <Chip>Default</Chip>
                )}
              </div>
              <ValueField
                label={variable.label}
                kind={variable.kind}
                value={value}
                onChange={(next) =>
                  editor.setValue(copy.id, variable.name, next, {
                    ...(["text", "number", "image", "font"].includes(variable.kind) || isRef(value)
                      ? { merge: `${copy.id}.${variable.name}` }
                      : {}),
                  })
                }
              />
            </div>
          );
        })}
      </Section>
      <Section title="Component">
        <a
          className="btn btn-secondary"
          href={`/graphic-components/${encodeURIComponent(component.id)}`}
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
    </>
  );
}
