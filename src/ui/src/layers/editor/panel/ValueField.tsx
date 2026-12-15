import { use } from "react";
import { Switch } from "../../../components/ui/Switch";
import { KIND_DEFAULTS } from "../../core/model";
import { escapeLit, parse, refsIn } from "../../core/refs";
import type { Kind, Value } from "../../core/types";
import { BoundValue } from "./BoundValue";
import { ColourField, NumberField, TextArea } from "./controls";
import { Pictures } from "./pictures";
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
  const { readOnlyReferences } = use(Pictures);
  if (readOnlyReferences && refsIn(props.value).length > 0)
    return <BoundValue {...props} kind={kind} />;
  if (kind === "text")
    return readOnlyReferences ? <PlainText {...props} /> : <RefInput {...props} />;
  const controls = {
    image: ImageSelect,
    font: FontPicker,
    number: NumericField,
    colour: ColourValue,
    visible: VisibilityValue,
  };
  const Control = controls[kind];
  if (readOnlyReferences) return <Control {...props} />;
  return (
    <ReferenceControl {...props} kind={kind} fallback={KIND_DEFAULTS[kind]}>
      <Control {...props} />
    </ReferenceControl>
  );
}

/** Words alone: a typed brace stays a brace. */
function PlainText({ label, value, onChange }: ValueProps) {
  const text = parse(value)
    .map((part) => part.lit)
    .join("");
  return <TextArea label={label} value={text} onChange={(next) => onChange(escapeLit(next))} />;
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
