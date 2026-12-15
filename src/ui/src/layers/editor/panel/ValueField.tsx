import { Switch } from "../../../components/ui/Switch";
import { KIND_DEFAULTS } from "../../core/model";
import type { Kind, Value } from "../../core/types";
import { ColourField, NumberField } from "./controls";
import { RefInput, type ReferenceScope } from "./RefInput";
import { ReferenceControl } from "./ReferenceValue";
import { FontPicker } from "./FontPicker";
import { ImageSelect } from "./ImageSelect";

export interface ValueProps {
  label: string;
  value: Value;
  onChange: (value: Value) => void;
}

export function ValueField({ kind, ...props }: ValueProps & ReferenceScope & { kind: Kind }) {
  if (kind === "text") return <RefInput {...props} />;
  const controls = {
    image: ImageSelect,
    font: FontPicker,
    number: NumericField,
    colour: ColourValue,
    visible: VisibilityValue,
  };
  const Control = controls[kind];
  return (
    <ReferenceControl {...props} kind={kind} fallback={KIND_DEFAULTS[kind]}>
      <Control {...props} />
    </ReferenceControl>
  );
}

function NumericField({ label, value, onChange }: ValueProps) {
  return <NumberField label={label} value={Number(value ?? 0)} onChange={onChange} />;
}

function ColourValue({ label, value, onChange }: ValueProps) {
  return <ColourField label={label} value={String(value ?? "")} onChange={onChange} />;
}

function VisibilityValue({ label, value, onChange }: ValueProps) {
  const shown = value !== false;
  return (
    <span className="inline-flex items-center gap-2">
      <Switch label={label} checked={shown} onChange={onChange} />
      <span aria-hidden="true">{shown ? "Shown" : "Hidden"}</span>
    </span>
  );
}
