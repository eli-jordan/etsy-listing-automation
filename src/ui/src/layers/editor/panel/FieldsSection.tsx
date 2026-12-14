import { useState, useSyncExternalStore } from "react";
import { KINDS } from "../../core/model";
import type { Field, Kind } from "../../core/types";
import type { LayerEditor } from "../store";
import { Section } from "./controls";
import { ValueField } from "./ValueField";
import { ErrorText } from "../../../components/ui/ErrorText";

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
        <div className="flex flex-wrap gap-1" role="group" aria-label="New field kind">
          {Object.entries(KINDS).map(([kind, info]) => (
            <button
              key={kind}
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                editor.addField(kind as Kind);
                setAdding(false);
              }}
            >
              {info.label}
            </button>
          ))}
        </div>
      )}
      {!fields.length && <p className="hint">No listing fields yet.</p>}
      {fields.map((field) => (
        <FieldCard key={`${field.name}:${field.label}`} field={field} editor={editor} />
      ))}
    </Section>
  );
}

function FieldCard({ field, editor }: { field: Field; editor: LayerEditor }) {
  const [label, setLabel] = useState(field.label);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const rename = () => {
    if (label === field.label || busy) return;
    if (!label.trim()) {
      setLabel(field.label);
      return;
    }
    setBusy(true);
    void editor
      .renameField(field.name, label)
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => setBusy(false));
  };
  return (
    <div className="editor-field-card" role="group" aria-label={field.label}>
      <div className="flex items-center gap-1">
        <select
          className="editor-field-kind"
          aria-label={`Kind of ${field.label}`}
          value={field.kind}
          disabled={busy}
          onChange={(event) => editor.reKindField(field.name, event.target.value as Kind)}
        >
          {Object.entries(KINDS).map(([kind, info]) => (
            <option key={kind} value={kind}>
              {info.label}
            </option>
          ))}
        </select>
        <input
          className="input min-w-0 flex-1"
          aria-label={`Name of ${field.label}`}
          value={label}
          disabled={busy}
          onChange={(event) => setLabel(event.target.value)}
          onBlur={rename}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
        <button
          type="button"
          className="btn-icon"
          aria-label={`Remove ${field.label}`}
          disabled={busy}
          onClick={() => editor.removeField(field.name)}
        >
          ×
        </button>
      </div>
      <code className="block truncate text-2xs text-ink-faint">listing.field.{field.name}</code>
      <ValueField
        label={`${field.label} value`}
        kind={field.kind}
        value={field.value}
        where="field"
        onChange={(value) => editor.setFieldValue(field.name, value)}
      />
      {error && <ErrorText>{error}</ErrorText>}
    </div>
  );
}
