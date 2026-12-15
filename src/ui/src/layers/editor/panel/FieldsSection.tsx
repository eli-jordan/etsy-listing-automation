import { useSyncExternalStore } from "react";
import type { LayerEditor } from "../store";
import { KindSection, NamedValueCard } from "./NamedValueCard";
import { ValueField } from "./ValueField";

export function FieldsSection({ editor }: { editor: LayerEditor }) {
  const { fields } = useSyncExternalStore(editor.subscribe, editor.snapshot);
  return (
    <KindSection title="Listing fields" label="New field kind" onAdd={editor.addField}>
      {!fields.length && <p className="hint">No listing fields yet.</p>}
      {fields.map((field, index) => (
        <NamedValueCard
          // A rename changes the name, and a new key would drop the box being typed in.
          key={index}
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
    </KindSection>
  );
}
