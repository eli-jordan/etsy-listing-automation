import { useState, useSyncExternalStore } from "react";
import type { LayerEditor } from "../store";
import { Section } from "./controls";
import { KindChoices, NamedValueCard } from "./NamedValueCard";
import { ValueField } from "./ValueField";

export function FieldsSection({ editor }: { editor: LayerEditor }) {
  const { fields } = useSyncExternalStore(editor.subscribe, editor.snapshot);
  const [adding, setAdding] = useState(false);
  return (
    <Section
      title="Listing fields"
      aside={
        <button
          type="button"
          className="btn-link"
          onClick={() => setAdding(!adding)}
          aria-expanded={adding}
        >
          + Add
        </button>
      }
    >
      {adding && (
        <KindChoices
          label="New field kind"
          onPick={(kind) => {
            editor.addField(kind);
            setAdding(false);
          }}
        />
      )}
      {!fields.length && <p className="hint">No listing fields yet.</p>}
      {fields.map((field) => (
        <NamedValueCard
          key={field.name}
          label={field.label}
          kind={field.kind}
          path={`listing.field.${field.name}`}
          onRename={(label) => editor.renameField(field.name, label)}
          onKind={(kind) => editor.reKindField(field.name, kind)}
          onRemove={() => editor.removeField(field.name)}
        >
          <ValueField
            label={`${field.label} value`}
            kind={field.kind}
            value={field.value}
            where="field"
            onChange={(value) => editor.setFieldValue(field.name, value)}
          />
        </NamedValueCard>
      ))}
    </Section>
  );
}
