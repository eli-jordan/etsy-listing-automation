import { useState } from "react";
import { ArrowUpIcon } from "@phosphor-icons/react/dist/csr/ArrowUp";
import { ArrowDownIcon } from "@phosphor-icons/react/dist/csr/ArrowDown";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { ErrorText } from "../../../components/ui/ErrorText";
import { KINDS } from "../../core/model";
import type { Component, Kind, Variable } from "../../core/types";
import type { LayerEditor } from "../store";
import { NumberField, PanelHead, Section } from "./controls";
import { ValueField } from "./ValueField";

export function ComponentSection({
  editor,
  component,
}: {
  editor: LayerEditor;
  component: Component;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <>
      <PanelHead title="Component" />
      <Section title="Name">
        <input
          className="input w-full"
          aria-label="Component name"
          value={component.name}
          onChange={(event) => editor.renameComponent(event.target.value)}
        />
      </Section>
      <Section title="Size">
        <div className="flex items-center gap-2">
          <span>W</span>
          <NumberField
            label="Canvas width"
            value={component.size[0]}
            unit="px"
            onChange={(width) => editor.resizeComponent(width, component.size[1])}
          />
          <span>H</span>
          <NumberField
            label="Canvas height"
            value={component.size[1]}
            unit="px"
            onChange={(height) => editor.resizeComponent(component.size[0], height)}
          />
        </div>
      </Section>
      <Section
        title="Variables"
        aside={
          <button
            type="button"
            className="btn-link"
            aria-expanded={adding}
            onClick={() => setAdding(!adding)}
          >
            + Add
          </button>
        }
      >
        {adding && (
          <div role="group" aria-label="New variable kind" className="flex flex-wrap gap-1">
            {Object.entries(KINDS).map(([kind, info]) => (
              <button
                key={kind}
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  editor.addVariable(kind as Kind);
                  setAdding(false);
                }}
              >
                {info.label}
              </button>
            ))}
          </div>
        )}
        <p className="hint">
          {component.variables.length
            ? "Each image starts from these defaults. Defaults can use data every listing has."
            : "Variables are what changes per image: a caption, a photo, a colour. Add one, then bind a part’s setting with its reference button."}
        </p>
        {component.variables.map((variable, index) => (
          <VariableCard
            key={`${variable.name}:${variable.label}`}
            variable={variable}
            editor={editor}
            index={index}
            count={component.variables.length}
          />
        ))}
      </Section>
    </>
  );
}

function VariableCard({
  variable,
  editor,
  index,
  count,
}: {
  variable: Variable;
  editor: LayerEditor;
  index: number;
  count: number;
}) {
  const [label, setLabel] = useState(variable.label);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const rename = () => {
    if (busy || label === variable.label) return;
    if (!label.trim()) return setLabel(variable.label);
    setBusy(true);
    void editor
      .renameVariable(variable.name, label)
      .catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : String(reason)),
      )
      .finally(() => setBusy(false));
  };
  return (
    <div className="editor-field-card" role="group" aria-label={variable.label}>
      <div className="flex items-center gap-1">
        <select
          className="editor-field-kind"
          aria-label={`Kind of ${variable.label}`}
          value={variable.kind}
          disabled={busy}
          onChange={(event) => editor.reKindVariable(variable.name, event.target.value as Kind)}
        >
          {Object.entries(KINDS).map(([kind, info]) => (
            <option key={kind} value={kind}>
              {info.label}
            </option>
          ))}
        </select>
        <input
          className="input min-w-0 flex-1"
          aria-label={`Name of ${variable.label}`}
          value={label}
          disabled={busy}
          onChange={(event) => setLabel(event.target.value)}
          onBlur={rename}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
        <button
          className="btn-icon"
          type="button"
          aria-label={`Move ${variable.label} up`}
          disabled={busy || index === 0}
          onClick={() => editor.moveVariable(variable.name, -1)}
        >
          <ArrowUpIcon aria-hidden="true" />
        </button>
        <button
          className="btn-icon"
          type="button"
          aria-label={`Move ${variable.label} down`}
          disabled={busy || index === count - 1}
          onClick={() => editor.moveVariable(variable.name, 1)}
        >
          <ArrowDownIcon aria-hidden="true" />
        </button>
        <button
          className="btn-icon"
          type="button"
          aria-label={`Remove ${variable.label}`}
          disabled={busy}
          onClick={() => editor.removeVariable(variable.name)}
        >
          <TrashIcon aria-hidden="true" />
        </button>
      </div>
      <code className="block text-2xs text-ink-faint">var.{variable.name}</code>
      <div className="mt-2">
        <ValueField
          label={`${variable.label} default`}
          kind={variable.kind}
          value={variable.default}
          where="default"
          onChange={(value) => editor.setVariableDefault(variable.name, value)}
        />
      </div>
      {error && <ErrorText>{error}</ErrorText>}
    </div>
  );
}
