import { Chip } from "../../../components/ui/Chip";
import { isRef } from "../../core/refs";
import { variableValue } from "../../core/resolve";
import type { Component, Context, Copy } from "../../core/types";
import type { LayerEditor } from "../store";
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
              where="instance"
              previewWhere={result.own ? "instance" : "default"}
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
    </>
  );
}
