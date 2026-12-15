import { ArrowDownIcon } from "@phosphor-icons/react/dist/csr/ArrowDown";
import { ArrowUpIcon } from "@phosphor-icons/react/dist/csr/ArrowUp";
import { useState } from "react";
import { attrsOf } from "../../core/model";
import { refsIn } from "../../core/refs";
import type { Component, Variable } from "../../core/types";
import { plural } from "../plural";
import type { LayerEditor } from "../store";
import { NumberField, PanelHead, Section } from "./controls";
import { KindChoices, NamedValueCard } from "./NamedValueCard";
import { ValueField } from "./ValueField";

/** A graphic component's own settings: its name, canvas size and variables. */
export function ComponentSection({
  editor,
  component,
}: {
  editor: LayerEditor;
  component: Component;
}) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const { name, size, variables } = component;
  return (
    <>
      <PanelHead title="Component" />
      <Section title="Name">
        <input
          className="input w-full"
          aria-label="Component name"
          value={draft ?? name}
          onChange={(event) => {
            setDraft(event.target.value);
            if (event.target.value.trim()) editor.renameComponent(event.target.value);
          }}
          onBlur={() => setDraft(null)}
        />
      </Section>
      <Section title="Size">
        <div className="editor-size">
          <span>W</span>
          <NumberField
            label="Canvas width"
            value={size[0]}
            unit="px"
            onChange={(width) => editor.resizeComponent(width, size[1])}
          />
          <span>H</span>
          <NumberField
            label="Canvas height"
            value={size[1]}
            unit="px"
            onChange={(height) => editor.resizeComponent(size[0], height)}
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
          <KindChoices
            label="New variable kind"
            onPick={(kind) => {
              editor.addVariable(kind);
              setAdding(false);
            }}
          />
        )}
        <p className="hint">
          {variables.length
            ? "Each image starts from these defaults. Defaults can use data every listing has."
            : "Variables are what changes per image: a caption, a photo, a colour. Add one, then bind any setting of a part to it with the { } button."}
        </p>
        {variables.map((variable, index) => (
          <VariableCard
            key={variable.name}
            variable={variable}
            editor={editor}
            uses={usesOf(component, variable.name)}
            first={index === 0}
            last={index === variables.length - 1}
          />
        ))}
      </Section>
    </>
  );
}

function usesOf({ elements }: Component, name: string): number {
  return elements.filter((element) =>
    attrsOf(element.type).some((attr) => refsIn(element[attr.key]).includes(`var.${name}`)),
  ).length;
}

function VariableCard({
  variable: { name, label, kind, default: value },
  editor,
  uses,
  first,
  last,
}: {
  variable: Variable;
  editor: LayerEditor;
  uses: number;
  first: boolean;
  last: boolean;
}) {
  return (
    <NamedValueCard
      label={label}
      kind={kind}
      path={`var.${name}`}
      onRename={(next) => editor.renameVariable(name, next)}
      onKind={(next) => editor.reKindVariable(name, next)}
      onRemove={() => editor.removeVariable(name)}
      actions={(busy) => (
        <>
          <button
            type="button"
            className="btn-icon"
            aria-label={`Move ${label} up`}
            disabled={busy || first}
            onClick={() => editor.moveVariable(name, -1)}
          >
            <ArrowUpIcon aria-hidden="true" />
          </button>
          <button
            type="button"
            className="btn-icon"
            aria-label={`Move ${label} down`}
            disabled={busy || last}
            onClick={() => editor.moveVariable(name, 1)}
          >
            <ArrowDownIcon aria-hidden="true" />
          </button>
        </>
      )}
    >
      <div className="editor-card-default">
        <span>Default</span>
        <ValueField
          label={`${label} default`}
          kind={kind}
          value={value}
          where="default"
          onChange={(next) => editor.setVariableDefault(name, next)}
        />
      </div>
      <small>
        {uses === 0
          ? "Not used yet: select a part and bind a setting with { }"
          : `Used by ${plural(uses, "part")}`}
      </small>
    </NamedValueCard>
  );
}
