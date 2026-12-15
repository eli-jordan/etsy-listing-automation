import { use } from "react";
import { Chip } from "../../../components/ui/Chip";
import { TYPED } from "../../core/model";
import { isRef, refsIn } from "../../core/refs";
import { variableValue } from "../../core/resolve";
import type { Component, Context, Copy } from "../../core/types";
import type { LayerEditor } from "../store";
import { Pictures } from "./pictures";
import { ValueField } from "./ValueField";

/** One card per variable of a component copy: its value here, and the way back to the default. */
export function CopyValues({
  editor,
  copy,
  component,
  context,
}: {
  editor: LayerEditor;
  copy: Copy;
  component: Component;
  context: Context;
}) {
  return (
    <>
      {component.variables.map((variable) => {
        const result = variableValue(component, copy.values ?? {}, variable.name, context);
        const value = result.own ? copy.values?.[variable.name] : variable.default;
        return (
          <div key={variable.name} className="editor-copy-value">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="font-semibold">{variable.label}</span>
              <DefaultState
                label={variable.label}
                own={result.own}
                bound={refsIn(value).length > 0}
                onReset={() => editor.setValue(copy.id, variable.name, undefined)}
              />
            </div>
            <ValueField
              label={variable.label}
              kind={variable.kind}
              value={value}
              where="instance"
              previewWhere={result.own ? "instance" : "default"}
              onChange={(next) =>
                editor.setValue(copy.id, variable.name, next, {
                  ...(TYPED.includes(variable.kind) || isRef(value)
                    ? { merge: `${copy.id}.${variable.name}` }
                    : {}),
                })
              }
            />
          </div>
        );
      })}
    </>
  );
}

/** Whether a value is the default, or the way back to it. A reference isn't reset where none can
 * be made again (the phone). */
function DefaultState({
  label,
  own,
  bound,
  onReset,
}: {
  label: string;
  own: boolean;
  bound: boolean;
  onReset: () => void;
}) {
  const { readOnlyReferences } = use(Pictures);
  if (!own) return <Chip>Default</Chip>;
  if (readOnlyReferences && bound) return null;
  return (
    <button
      type="button"
      className="btn-link text-xs"
      aria-label={`Reset ${label} to default`}
      onClick={onReset}
    >
      {readOnlyReferences ? "Reset" : "Default"}
    </button>
  );
}
