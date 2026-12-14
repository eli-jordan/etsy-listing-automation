import { Switch } from "../../../components/ui/Switch";
import { isRef } from "../../core/refs";
import type { Kind, Value } from "../../core/types";
import { ColourField, NumberField, TextArea } from "./controls";
import { FontPicker } from "./FontPicker";
import { ImageSelect } from "./ImageSelect";

export interface ValueProps {
  label: string;
  value: Value;
  onChange: (value: Value) => void;
}

export function ValueField({ kind, ...props }: ValueProps & { kind: Kind }) {
  if (isRef(props.value) && kind !== "text") return <PlainField {...props} />;
  const controls = {
    text: MultilineField,
    image: ImageSelect,
    font: FontPicker,
    number: NumericField,
    colour: ColourValue,
    visible: VisibilityValue,
  };
  const Control = controls[kind];
  return <Control {...props} />;
}

export function PlainField({ label, value, onChange }: ValueProps) {
  return (
    <input
      className="input w-full"
      aria-label={label}
      value={String(value ?? "")}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

function MultilineField({ label, value, onChange }: ValueProps) {
  return <TextArea label={label} value={String(value ?? "")} onChange={onChange} />;
}

function NumericField({ label, value, onChange }: ValueProps) {
  return <NumberField label={label} value={Number(value ?? 0)} onChange={onChange} />;
}

function ColourValue({ label, value, onChange }: ValueProps) {
  return <ColourField label={label} value={String(value ?? "")} onChange={onChange} />;
}

function VisibilityValue({ label, value, onChange }: ValueProps) {
  return <Switch label={label} checked={value !== false} onChange={onChange} />;
}
